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
  // Lock order everywhere: the request (the caller locks or updates it first), then its children,
  // then their photos. Locking the children now also holds off an upload for one of them: its
  // media insert checks the child's key, so it waits and then fails on the deleted child instead
  // of landing between the detach and the delete, where the cascade would drop it.
  const waiting = await db
    .select({ id: children.id })
    .from(children)
    .where(inArray(children.joinRequestId, [...joinRequestIds]))
    .for('update');
  if (waiting.length === 0) return;
  const ids = waiting.map((c) => c.id);
  await db.update(media).set({ childId: null }).where(inArray(media.childId, ids));
  await db.delete(children).where(inArray(children.id, ids));
};
