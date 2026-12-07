import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './client';
import { POST_PHOTO_REFUSED } from '@team-impact/contracts';
import {
  newPostBody,
  photoUploadError,
  PHOTO_REMOVED_NOTE,
  postFailure,
  UploadProblem,
} from './uploads';

const apiError = (status: number, message: string, issues?: { message: string }[]) =>
  new ApiRequestError(status, {
    error: { code: 'x', message, ...(issues && { issues }) },
  } as never);

describe('newPostBody', () => {
  it('sends a picked photo only as its upload id, never as a link', () => {
    expect(newPostBody('Hi', null)).toEqual({ text: 'Hi' });
    expect(newPostBody('Hi', 'media-1')).toEqual({ text: 'Hi', imageMediaId: 'media-1' });
    expect(newPostBody('Hi', 'media-1')).not.toHaveProperty('imageUrl');
  });
});

describe('photoUploadError', () => {
  it('shows a picked photo’s problem and the API’s plain words', () => {
    expect(photoUploadError(new UploadProblem('Choose a JPEG, PNG or WebP photo.'))).toBe(
      'Choose a JPEG, PNG or WebP photo.',
    );
    expect(
      photoUploadError(
        apiError(400, 'Request validation failed', [
          { message: 'Confirm you have the right to share this photo.' },
        ]),
      ),
    ).toBe('Confirm you have the right to share this photo.');
    expect(photoUploadError(apiError(401, 'Sign in first'))).toBe('Sign in first');
  });

  it('never shows anything raw', () => {
    expect(photoUploadError(apiError(500, 'bucket exploded'))).toBe(
      'The photo didn’t upload. Try again.',
    );
    expect(photoUploadError(new TypeError('Failed to fetch'))).toBe(
      'The photo didn’t upload. Try again.',
    );
  });
});

describe('postFailure', () => {
  const blocked = apiError(422, 'This goes against the community guidelines, so it wasn’t posted.');
  const spent = apiError(400, POST_PHOTO_REFUSED);

  it('takes a used-up photo off the post and says so plainly', () => {
    for (const e of [blocked, spent]) {
      const out = postFailure(e, true);
      expect(out.dropPhoto).toBe(true);
      expect(out.message).toContain(e.message);
      expect(out.message).toContain(PHOTO_REMOVED_NOTE);
    }
  });

  it('keeps the photo for anything else, and says nothing extra without one', () => {
    expect(postFailure(apiError(403, 'You can’t post in this community'), true)).toEqual({
      message: 'You can’t post in this community',
      dropPhoto: false,
    });
    expect(postFailure(new TypeError('Failed to fetch'), true).dropPhoto).toBe(false);
    expect(postFailure(blocked, false)).toEqual({ message: blocked.message, dropPhoto: false });
  });
});
