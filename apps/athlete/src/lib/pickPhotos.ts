import { MAX_POST_PHOTOS } from '@team-impact/contracts';

export type Picked = { uri: string; assetId?: string | null };

export function addPicked<T extends Picked>(
  current: T[],
  picked: T[],
  max = MAX_POST_PHOTOS,
): { photos: T[]; skippedDuplicates: number; skippedOverLimit: number } {
  const photos = [...current];
  let skippedDuplicates = 0;
  let skippedOverLimit = 0;

  for (const photo of picked) {
    const duplicate = photos.some(
      (other) => other.uri === photo.uri || (!!photo.assetId && other.assetId === photo.assetId),
    );
    if (duplicate) skippedDuplicates++;
    else if (photos.length >= max) skippedOverLimit++;
    else photos.push(photo);
  }

  return { photos, skippedDuplicates, skippedOverLimit };
}

export function postPhotoMediaIds(
  photos: readonly { selectionId: number }[],
  uploads: ReadonlyMap<number, string>,
): string[] {
  return photos.map(({ selectionId }) => {
    const mediaId = uploads.get(selectionId);
    if (mediaId === undefined) throw new Error('A selected photo has not been uploaded.');
    return mediaId;
  });
}

type SelectedUploads = {
  uploads: Map<number, string>;
} & ({ ok: true; imageMediaIds: string[] } | { ok: false; error: unknown });

/** Returns the upload IDs in selection order and keeps progress if an upload fails. */
export async function uploadSelectedPhotos<T extends { selectionId: number }>(
  photos: readonly T[],
  previousUploads: ReadonlyMap<number, string>,
  upload: (photo: T) => Promise<string>,
): Promise<SelectedUploads> {
  const uploads = new Map(previousUploads);
  try {
    for (const photo of photos) {
      if (!uploads.has(photo.selectionId)) {
        uploads.set(photo.selectionId, await upload(photo));
      }
    }
    return { ok: true, uploads, imageMediaIds: postPhotoMediaIds(photos, uploads) };
  } catch (error) {
    return { ok: false, uploads, error };
  }
}
