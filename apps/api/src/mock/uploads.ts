import { createHash, randomUUID } from 'node:crypto';
import type { MediaPurpose, UploadRequest } from '@team-impact/contracts';
import { matchesSignature } from '../storage/sniff';
import { canSeeChild } from './profiles';
import { canManageTeam } from './team';
import type { MockUser, MockWorld } from './world';

/**
 * Uploads on the mock API, following the real flow from the uploads PR (#8, `routes/media.ts`):
 *
 *   POST /uploads             ask for a signed URL (rights affirmed for photos)
 *   PUT  <url>                send the file there, with exactly the type and size asked for
 *   POST /uploads/:id/complete  confirm; a child photo becomes the child's photo
 *   GET  /media/:id           read it, only if you may (a child photo: their team and family)
 *
 * Same paths, bodies and rules as the real API, so the app's upload code doesn't change when it
 * moves off the mock. The difference: files live in memory, and the "signed URL" is a mock-only
 * PUT route on this API that expires like a real one.
 */

const removeWhere = <T>(items: T[], drop: (item: T) => boolean) => {
  for (let i = items.length - 1; i >= 0; i--) if (drop(items[i]!)) items.splice(i, 1);
};

/** How long a signed upload URL works, as on the real API. */
export const UPLOAD_URL_TTL_MS = 5 * 60 * 1000;

export interface MockUpload {
  id: string;
  token: string;
  ownerId: string;
  purpose: MediaPurpose;
  childId: string | null;
  teamId: string | null;
  mimeType: string;
  sizeBytes: number;
  rightsAffirmedAt: string | null;
  status: 'pending' | 'ready' | 'taken_down';
  contentHash: string | null;
  expiresAt: number;
  /** The file, once PUT. */
  bytes: Buffer | null;
}

/** Starts an upload, or explains why `u` can't. Mirrors POST /uploads on the real API. */
export const startUpload = (
  world: MockWorld,
  u: MockUser,
  body: UploadRequest,
  now = Date.now(),
): MockUpload | { status: number; error: string } => {
  const childId = body.purpose === 'child_photo' ? body.childId : null;
  if (childId && !world.children.some((c) => c.id === childId && c.parentId === u.id)) {
    return { status: 403, error: 'Only the child’s parent can upload their photo' };
  }
  const teamId = body.purpose === 'team_logo' ? body.teamId : null;
  if (teamId) {
    if (!world.teams.some((t) => t.id === teamId)) return { status: 404, error: 'No such team' };
    if (!canManageTeam(world, u, teamId)) {
      return { status: 403, error: 'Only this team’s coaches can change its logo' };
    }
  }
  const upload: MockUpload = {
    id: world.newId(),
    token: randomUUID(),
    ownerId: u.id,
    purpose: body.purpose,
    childId,
    teamId,
    mimeType: body.mimeType,
    sizeBytes: body.sizeBytes,
    rightsAffirmedAt: 'rightsAffirmed' in body ? new Date(now).toISOString() : null,
    status: 'pending',
    contentHash: null,
    expiresAt: now + UPLOAD_URL_TTL_MS,
    bytes: null,
  };
  world.uploads.push(upload);
  return upload;
};

/**
 * Accepts the file at the signed URL. Like a real presigned URL, the URL itself is the permission:
 * no session is needed, but it must still be pending and unexpired, and the file must be exactly
 * the type and size that were signed.
 */
export const receiveFile = (
  world: MockWorld,
  id: string,
  token: string | undefined,
  contentType: string | undefined,
  bytes: Buffer,
  now = Date.now(),
): { status: number; error: string } | null => {
  const upload = world.uploads.find((x) => x.id === id);
  if (!upload || token !== upload.token) {
    return { status: 403, error: 'This upload link is invalid' };
  }
  if (upload.status !== 'pending' || now > upload.expiresAt) {
    return { status: 403, error: 'This upload link has expired' };
  }
  if (contentType !== upload.mimeType || bytes.length !== upload.sizeBytes) {
    return { status: 403, error: 'The file doesn’t match what this link was signed for' };
  }
  upload.bytes = bytes;
  return null;
};

/** Takes the file at `team`'s logo (if any) out of the store. */
export const clearTeamLogo = (world: MockWorld, team: { id: string; logoUrl: string | null }) => {
  const old = team.logoUrl?.split('/').pop();
  if (old) removeWhere(world.uploads, (x) => x.id === old);
  team.logoUrl = null;
};

/** Confirms an upload. A child photo becomes the child's photo, served from `mediaUrl`. */
export const completeUpload = (
  world: MockWorld,
  u: MockUser,
  id: string,
  mediaUrl: string,
): { status: number; error: string } | null => {
  const upload = world.uploads.find((x) => x.id === id);
  if (!upload || upload.ownerId !== u.id || upload.status === 'taken_down') {
    return { status: 404, error: 'Upload not found' };
  }
  if (upload.status === 'ready') return null; // confirming twice is harmless
  if (!upload.bytes) return { status: 409, error: 'The file has not been uploaded yet' };
  if (upload.purpose === 'post_image') {
    if (!matchesSignature(upload.mimeType, upload.bytes)) {
      upload.bytes = null;
      return { status: 400, error: 'The uploaded file isn’t the file that was signed for' };
    }
    upload.contentHash = createHash('sha256').update(upload.bytes).digest('hex');
  }
  upload.status = 'ready';
  if (upload.childId) {
    const child = world.children.find((c) => c.id === upload.childId);
    if (child) child.photoUrl = mediaUrl;
  }
  if (upload.teamId) {
    if (!canManageTeam(world, u, upload.teamId)) {
      return { status: 403, error: 'Only this team’s coaches can change its logo' };
    }
    const team = world.teams.find((t) => t.id === upload.teamId);
    if (team) {
      // The logo it replaces is no longer served.
      const old = team.logoUrl?.split('/').pop();
      if (old) removeWhere(world.uploads, (x) => x.id === old && x.id !== upload.id);
      team.logoUrl = mediaUrl;
    }
  }
  return null;
};

/**
 * Whether `u` may read a finished upload. A child photo goes to exactly who may see the child's
 * profile (team and family, never recruiters, not across a block); anything else to its owner,
 * until the feature that shows it adds its own rule (as on the real API).
 */
export const canViewUpload = (world: MockWorld, u: MockUser, upload: MockUpload) => {
  if (upload.status !== 'ready') return false;
  // Team logos are branding: any signed-in user.
  if (upload.purpose === 'team_logo') return true;
  if (upload.purpose === 'post_image') return readsPostPhoto(world, u, upload);
  if (upload.purpose !== 'child_photo') return upload.ownerId === u.id;
  const child = world.children.find((c) => c.id === upload.childId);
  return !!child && canSeeChild(world, child, u);
};

/**
 * Who sees a post photo. Before it's on a post: its owner. Once it is: exactly the post's readers
 * (approved, or the author's own while held; never across a block, never a team's to outsiders),
 * so its owner too loses it with the post. Staff see every post photo, since they moderate every
 * post. A photo is on one post at most (as `post_images.media_id` on the real API).
 */
const readsPostPhoto = (world: MockWorld, u: MockUser, upload: MockUpload) => {
  const p = world.posts.find((x) => x.imageMediaIds?.includes(upload.id));
  if (!p) return upload.ownerId === u.id;
  if (u.role === 'staff') return true;
  const c = world.communities.find((x) => x.id === p.communityId);
  return !!c && world.readsCommunity(c, u) && !!world.postView(p, c, u);
};

/** The author's available post photos in request order, or null if any is unavailable. */
export const ownPostPhotos = (world: MockWorld, u: MockUser, mediaIds: string[]) => {
  const photos = [];
  for (const mediaId of mediaIds) {
    const upload = world.uploads.find((x) => x.id === mediaId);
    if (
      !upload?.bytes ||
      upload.ownerId !== u.id ||
      upload.purpose !== 'post_image' ||
      upload.status !== 'ready' ||
      world.posts.some((p) => p.imageMediaIds?.includes(mediaId))
    ) {
      return null;
    }
    photos.push({ ...upload, bytes: upload.bytes });
  }
  return photos;
};

export const takeDownUpload = (world: MockWorld, upload: MockUpload) => {
  upload.status = 'taken_down';
  upload.bytes = null;
  const post = world.posts.find((p) => p.imageMediaIds?.includes(upload.id));
  if (post) post.imageMediaIds = post.imageMediaIds!.filter((id) => id !== upload.id);
  for (const child of world.children) {
    if (child.photoUrl?.endsWith(`/media/${upload.id}`)) child.photoUrl = null;
  }
  for (const team of world.teams) {
    if (team.logoUrl?.endsWith(`/media/${upload.id}`)) team.logoUrl = null;
  }
};
