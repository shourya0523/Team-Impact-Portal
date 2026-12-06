import type { Notification } from '@team-impact/contracts';

/** What a notification opens: a post, an event or a community. */
export type NotificationTarget = Notification['target'];

const KINDS: readonly NotificationTarget['kind'][] = ['post', 'event', 'community'];

/** What the API puts in a push's `data` (apps/api/src/push/outbox.ts): ids only. */
export interface PushData {
  notificationId: string;
  target: NotificationTarget;
}

/**
 * Reads a push's `data`, which arrives from outside the app: anything not shaped like ours (an
 * old build's push, a test push from Expo's tool) is ignored rather than trusted.
 */
export const pushDataOf = (data: unknown): PushData | null => {
  if (!data || typeof data !== 'object') return null;
  const { notificationId, target } = data as Record<string, unknown>;
  if (typeof notificationId !== 'string' || !target || typeof target !== 'object') return null;
  const { kind, id } = target as Record<string, unknown>;
  if (typeof id !== 'string' || !id || !KINDS.includes(kind as NotificationTarget['kind'])) {
    return null;
  }
  return { notificationId, target: { kind: kind as NotificationTarget['kind'], id } };
};

/** The screen a notification opens, the same from the list and from a push. */
export const hrefOf = (target: NotificationTarget) =>
  target.kind === 'post'
    ? ({ pathname: '/home/posts/[id]', params: { id: target.id } } as const)
    : target.kind === 'event'
      ? ({ pathname: '/events/[id]', params: { id: target.id } } as const)
      : ({ pathname: '/me/communities/[id]', params: { id: target.id } } as const);
