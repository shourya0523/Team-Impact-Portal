import { describe, expect, it } from 'vitest';
import { safeNext } from './next';

describe('safeNext', () => {
  it('keeps paths inside the app', () => {
    expect(safeNext('/scan?code=ABC')).toBe('/scan?code=ABC');
    expect(safeNext('/invite/tok')).toBe('/invite/tok');
  });

  it('drops anything that could leave the app', () => {
    for (const next of [undefined, '', '//evil.example', 'https://evil.example', 'javascript:x']) {
      expect(safeNext(next)).toBeNull();
    }
  });
});
