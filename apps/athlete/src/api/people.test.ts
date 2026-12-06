import { describe, expect, it } from 'vitest';
import { peoplePath } from './people';

describe('peoplePath', () => {
  it('asks for everyone with nothing set', () => {
    expect(peoplePath({})).toBe('/people');
  });

  it('sends only the filters that are set, switches as "true"', () => {
    expect(peoplePath({ q: 'Priya', alumni: 'true', mentoring: 'false', city: '' })).toBe(
      '/people?q=Priya&alumni=true',
    );
  });

  it('adds the cursor for the next page', () => {
    expect(peoplePath({ hiring: 'true' }, 'abc')).toBe('/people?hiring=true&cursor=abc');
  });
});
