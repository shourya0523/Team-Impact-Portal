import { describe, expect, it } from 'vitest';
import { mediaUrl } from './media-url';

const ID = '00000000-0000-4000-8000-000000000123';

describe('mediaUrl', () => {
  it('builds `<apiUrl>/media/:id`, whether or not the base ends in a slash', () => {
    expect(mediaUrl('https://api.example.test/api', ID)).toBe(
      `https://api.example.test/api/media/${ID}`,
    );
    expect(mediaUrl('https://api.example.test/api/', ID)).toBe(
      `https://api.example.test/api/media/${ID}`,
    );
    expect(mediaUrl('http://localhost:3000//', ID)).toBe(`http://localhost:3000/media/${ID}`);
  });

  it('is null without a file', () => {
    expect(mediaUrl('https://api.example.test/api', null)).toBeNull();
  });
});
