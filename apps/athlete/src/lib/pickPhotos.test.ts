import { describe, expect, it } from 'vitest';

import { addPicked } from './pickPhotos';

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
