import { describe, expect, it } from 'vitest';
import { HEALTH_TEXT_MESSAGE } from '@team-impact/contracts';
import { validateChildProfile } from './childProfile';

describe('validateChildProfile', () => {
  it('accepts valid first name, whole-number age 1–12, and optional bio', () => {
    expect(
      validateChildProfile({ firstName: '  Ella ', age: '10', bio: ' Loves soccer and art ' }),
    ).toEqual({
      ok: true,
      data: { firstName: 'Ella', age: 10, bio: 'Loves soccer and art' },
    });

    expect(validateChildProfile({ firstName: 'Leo', age: '1', bio: '   ' })).toEqual({
      ok: true,
      data: { firstName: 'Leo', age: 1, bio: null },
    });

    expect(validateChildProfile({ firstName: 'Mia', age: '12', bio: '' })).toEqual({
      ok: true,
      data: { firstName: 'Mia', age: 12, bio: null },
    });
  });

  it('requires a first name up to 80 characters with plain messages', () => {
    const empty = validateChildProfile({ firstName: '   ', age: '8', bio: '' });
    expect(empty).toEqual({ ok: false, error: 'Enter your child’s first name.' });

    const tooLong = validateChildProfile({ firstName: 'A'.repeat(81), age: '8', bio: '' });
    expect(tooLong).toEqual({
      ok: false,
      error: 'Keep the first name to 80 characters or fewer.',
    });
  });

  it('explains plainly at age 13+ that at 13 they can have their own teen account', () => {
    for (const age of ['13', '15', '18']) {
      const res = validateChildProfile({ firstName: 'Ella', age, bio: '' });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).not.toMatch(/Too big|expected number/i);
        expect(res.error).toMatch(/13/);
        expect(res.error).toMatch(/sign up themselves/i);
      }
    }
  });

  it('rejects non-numeric, decimal, empty, zero or negative ages with plain text', () => {
    for (const age of ['abc', '9.5', '', '  ', '0', '-2']) {
      const res = validateChildProfile({ firstName: 'Ella', age, bio: '' });
      expect(res).toEqual({
        ok: false,
        error: 'Enter a whole number from 1 to 12 for age.',
      });
    }
  });

  it('refuses health text and overly long bios', () => {
    expect(
      validateChildProfile({ firstName: 'Ella', age: '9', bio: 'chemo treatment schedule' }),
    ).toEqual({ ok: false, error: HEALTH_TEXT_MESSAGE });

    expect(validateChildProfile({ firstName: 'Ella', age: '9', bio: 'x'.repeat(301) })).toEqual({
      ok: false,
      error: 'Keep interests to 300 characters or fewer.',
    });
  });
});
