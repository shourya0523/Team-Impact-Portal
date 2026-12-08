import { describe, expect, it, vi } from 'vitest';

import { addPicked, postPhotoMediaIds, uploadSelectedPhotos } from './pickPhotos';

describe('addPicked', () => {
  it('keeps selection order, limiting five existing plus three new photos to six', () => {
    const assets = Array.from({ length: 8 }, (_, n) => ({ uri: `photo-${n}` }));
    expect(addPicked(assets.slice(0, 5), assets.slice(5))).toEqual({
      photos: assets.slice(0, 6),
      skippedDuplicates: 0,
      skippedOverLimit: 2,
    });
  });

  it('skips a re-picked asset even if the picker gives it a new URI', () => {
    const first = { uri: 'first', assetId: 'same-asset' };
    expect(addPicked([first], [{ uri: 'second', assetId: first.assetId }])).toEqual({
      photos: [first],
      skippedDuplicates: 1,
      skippedOverLimit: 0,
    });
  });

  it('deduplicates by URI within a picker batch, even without matching IDs', () => {
    const first = { uri: 'first', assetId: null };
    expect(addPicked([], [first, { uri: first.uri, assetId: 'different-id' }])).toEqual({
      photos: [first],
      skippedDuplicates: 1,
      skippedOverLimit: 0,
    });
  });
});

describe('postPhotoMediaIds', () => {
  it('uses only the current selection in order when retrying after a removal and replacement', () => {
    const original = { selectionId: 1, uri: 'reused-uri' };
    const kept = { selectionId: 2, uri: 'kept-uri' };
    const removed = { selectionId: 3, uri: 'removed-uri' };
    const replacement = { selectionId: 4, uri: original.uri };
    const uploaded = new Map([
      [original.selectionId, 'old-upload'],
      [kept.selectionId, 'kept-upload'],
      [removed.selectionId, 'removed-upload'],
    ]);

    expect(() => postPhotoMediaIds([replacement, kept], uploaded)).toThrow(
      'A selected photo has not been uploaded.',
    );

    uploaded.set(replacement.selectionId, 'replacement-upload');
    expect(postPhotoMediaIds([replacement, kept], uploaded)).toEqual([
      'replacement-upload',
      'kept-upload',
    ]);
    expect(postPhotoMediaIds([], uploaded)).toEqual([]);
  });
});

describe('uploadSelectedPhotos', () => {
  it('reuses finished uploads and omits removed photos when retrying after an upload fails', async () => {
    const removed = { selectionId: 1, uri: 'removed-uri' };
    const kept = { selectionId: 2, uri: 'kept-uri' };
    const failed = { selectionId: 3, uri: 'failed-uri' };
    const replacement = { selectionId: 4, uri: removed.uri };
    const failure = new Error('Upload interrupted');
    const upload = vi.fn(
      async ({ selectionId }: { selectionId: number }) => `media-${selectionId}`,
    );
    upload
      .mockResolvedValueOnce('media-1')
      .mockResolvedValueOnce('media-2')
      .mockRejectedValueOnce(failure);

    const first = await uploadSelectedPhotos([removed, kept, failed], new Map(), upload);
    expect(first).toMatchObject({ ok: false, error: failure });
    expect(upload.mock.calls).toEqual([[removed], [kept], [failed]]);
    upload.mockClear();

    const retry = await uploadSelectedPhotos([kept, failed, replacement], first.uploads, upload);
    expect(upload.mock.calls).toEqual([[failed], [replacement]]);
    expect(retry).toMatchObject({ ok: true, imageMediaIds: ['media-2', 'media-3', 'media-4'] });
  });
});
