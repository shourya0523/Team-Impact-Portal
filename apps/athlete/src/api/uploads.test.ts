import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './client';
import { newPostBody, photoUploadError, UploadProblem } from './uploads';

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
