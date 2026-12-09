import { asc, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import { postImages } from '../db/schema';
import { mediaUrl } from '../routes/media-url';

export const postImageIdsByPost = async (db: Db, postIds: string[]) => {
  const byPost = new Map<string, string[]>();
  if (!postIds.length) return byPost;
  const rows = await db
    .select({ postId: postImages.postId, mediaId: postImages.mediaId })
    .from(postImages)
    .where(inArray(postImages.postId, postIds))
    .orderBy(asc(postImages.position));
  for (const { postId, mediaId } of rows) {
    const ids = byPost.get(postId);
    if (ids) ids.push(mediaId);
    else byPost.set(postId, [mediaId]);
  }
  return byPost;
};

export const postGallery = (apiUrl: string, ids: string[]) => {
  const images = ids.map((id) => ({ url: mediaUrl(apiUrl, id)! }));
  return { images, imageUrl: images[0]?.url ?? null };
};

/** Legacy uploads can have no fingerprint. Only known hashes can prove two files are identical. */
export const hasDuplicatePhotoContent = (photos: { contentHash: string | null }[]) => {
  const hashes = photos.flatMap(({ contentHash }) => (contentHash === null ? [] : [contentHash]));
  return new Set(hashes).size !== hashes.length;
};
