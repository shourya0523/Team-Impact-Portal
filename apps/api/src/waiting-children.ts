import { inArray } from 'drizzle-orm';
import type { Db } from './db/client';
import { children, media } from './db/schema';

/**
 * Deletes the children waiting with these join requests: withdrawn, declined, or gone with their
 * parent's deleted account. A photo the parent already uploaded for one stays a media row they own,
 * with no child. Otherwise the `media.child_id` cascade would drop the row and leave the file in the
 * bucket for good: erasing the account finds files only through their rows (account-deletion.ts).
 * Run it inside the caller's transaction.
 */
export const deleteWaitingChildren = async (db: Db, joinRequestIds: readonly string[]) => {
  if (joinRequestIds.length === 0) return;
  const waiting = db
    .select({ id: children.id })
    .from(children)
    .where(inArray(children.joinRequestId, [...joinRequestIds]));
  await db.update(media).set({ childId: null }).where(inArray(media.childId, waiting));
  await db.delete(children).where(inArray(children.joinRequestId, [...joinRequestIds]));
};
