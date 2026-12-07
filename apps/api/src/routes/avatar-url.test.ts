import { describe, expect, it } from 'vitest';
import { avatarUrlOf } from './avatar-url';

describe('avatarUrlOf', () => {
  it('serves a Google profile picture, the only picture any sign-up stores', () => {
    for (const url of [
      'https://lh3.googleusercontent.com/a/ACg8ocK-maya=s96-c',
      'https://lh6.googleusercontent.com/-abc/photo.jpg',
    ]) {
      expect(avatarUrlOf(url)).toBe(url);
    }
  });

  it('serves nothing else: other hosts, look-alikes, plain http and non-links', () => {
    for (const image of [
      'https://tracker.example/x.png',
      'https://lh3.googleusercontent.com.attacker.example/a/x',
      'https://evilgoogleusercontent.com/a/x',
      'http://lh3.googleusercontent.com/a/x',
      'https://user:pass@lh3.googleusercontent.com/a/x',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'not a url',
      '',
      null,
      undefined,
    ]) {
      expect(avatarUrlOf(image), String(image)).toBeNull();
    }
  });
});
