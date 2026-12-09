import { describe, expect, it } from 'vitest';
import { CreatePostRequest, Post } from './posts';

const id = '00000000-0000-4000-8000-000000000001';
const request = { communityId: id, text: 'Game day' };

describe('post photos', () => {
  it('refuses seven distinct upload ids', () => {
    const imageMediaIds = Array.from({ length: 7 }, (_, i) => id.slice(0, -1) + (i + 1));
    const result = CreatePostRequest.safeParse({ ...request, imageMediaIds });
    expect(result.error?.issues[0]?.message).toBe('Add up to 6 photos.');
  });

  it('refuses a repeated upload id', () => {
    const result = CreatePostRequest.safeParse({ ...request, imageMediaIds: [id, id] });
    expect(result.error?.issues[0]?.message).toBe(
      'You added the same photo twice. Remove the copy and try again.',
    );
  });

  it('refuses the old single-photo field', () => {
    expect(CreatePostRequest.safeParse({ ...request, imageMediaId: id }).success).toBe(false);
  });

  it('preserves the empty gallery on a post without photos', () => {
    const post = {
      id,
      kind: 'post',
      author: { id, firstName: 'A', lastName: 'B', role: 'athlete', avatarUrl: null },
      community: { id, name: 'Team', kind: 'team' },
      text: 'Game day',
      images: [],
      imageUrl: null,
      official: false,
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
      moderation: 'approved',
      createdAt: '2026-10-13T12:00:00.000Z',
    };
    expect(Post.parse(post)).toEqual(post);
    expect(Post.safeParse({ ...post, images: undefined }).success).toBe(false);
  });
});
