import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from './client';
import {
  DUPLICATE_PHOTO_MESSAGE,
  POST_PHOTO_REFUSED,
  TOO_MANY_PHOTOS_MESSAGE,
} from '@team-impact/contracts';
import {
  newPostBody,
  photoUploadError,
  PHOTO_REMOVED_NOTE,
  postFailure,
  uploadPhoto,
  UploadProblem,
} from './uploads';

afterEach(() => vi.unstubAllGlobals());

const apiError = (status: number, message: string, issues?: { message: string }[]) =>
  new ApiRequestError(status, {
    error: { code: 'x', message, ...(issues && { issues }) },
  } as never);

describe('newPostBody', () => {
  it('sends the upload IDs in selection order and omits photos for a text-only post', () => {
    expect(newPostBody('Hi', [])).toEqual({ text: 'Hi' });
    expect(newPostBody('Hi', ['media-2', 'media-1'])).toEqual({
      text: 'Hi',
      imageMediaIds: ['media-2', 'media-1'],
    });
  });
});

describe('photoUploadError', () => {
  it('shows a plain-English message when the picked blob is empty', async () => {
    const blob = new Blob([], { type: 'image/jpeg' });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(blob))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 'validation_error',
              message: 'Request validation failed',
              issues: [
                { path: ['body', 'sizeBytes'], message: 'Too small: expected number to be >0' },
              ],
            },
          }),
          { status: 400 },
        ),
      );
    vi.stubGlobal('fetch', fetch);

    const message = await uploadPhoto('file:///empty.jpg', { purpose: 'post_image' }).catch(
      photoUploadError,
    );
    expect(message).toBe('The photo didn’t upload. Try again.');
  });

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
    expect(postFailure(blocked, true)).toEqual({
      message: `${blocked.message} ${PHOTO_REMOVED_NOTE}`,
      dropPhoto: true,
    });
  });

  it('shows the server’s photo refusal verbatim and clears spent photos', () => {
    expect(postFailure(spent, true)).toEqual({ message: POST_PHOTO_REFUSED, dropPhoto: true });
  });

  it.each([DUPLICATE_PHOTO_MESSAGE, TOO_MANY_PHOTOS_MESSAGE])(
    'shows the server’s correction verbatim and keeps the photos to edit',
    (message) => {
      expect(postFailure(apiError(400, message), true)).toEqual({ message, dropPhoto: false });
    },
  );

  it('keeps the photo for anything else, and says nothing extra without one', () => {
    expect(postFailure(apiError(403, 'You can’t post in this community'), true)).toEqual({
      message: 'You can’t post in this community',
      dropPhoto: false,
    });
    expect(postFailure(new TypeError('Failed to fetch'), true).dropPhoto).toBe(false);
    expect(postFailure(blocked, false)).toEqual({ message: blocked.message, dropPhoto: false });
  });
});
