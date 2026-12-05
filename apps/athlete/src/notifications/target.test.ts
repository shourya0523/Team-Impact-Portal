import { describe, expect, it } from 'vitest';
import { hrefOf, pushDataOf } from './target';

describe('push data', () => {
  it('reads the API’s push data', () => {
    expect(
      pushDataOf({ notificationId: 'n1', target: { kind: 'event', id: 'e1' }, extra: 'x' }),
    ).toEqual({ notificationId: 'n1', target: { kind: 'event', id: 'e1' } });
  });

  it('ignores anything else', () => {
    for (const data of [
      undefined,
      null,
      'text',
      {},
      { notificationId: 'n1' },
      { notificationId: 'n1', target: { kind: 'profile', id: 'u1' } },
      { notificationId: 'n1', target: { kind: 'post', id: '' } },
      { notificationId: 1, target: { kind: 'post', id: 'p1' } },
    ]) {
      expect(pushDataOf(data)).toBeNull();
    }
  });

  it('opens the same screens as the notifications list', () => {
    expect(hrefOf({ kind: 'post', id: 'p1' })).toEqual({
      pathname: '/home/posts/[id]',
      params: { id: 'p1' },
    });
    expect(hrefOf({ kind: 'event', id: 'e1' }).pathname).toBe('/events/[id]');
    expect(hrefOf({ kind: 'community', id: 'c1' }).pathname).toBe('/me/communities/[id]');
  });
});
