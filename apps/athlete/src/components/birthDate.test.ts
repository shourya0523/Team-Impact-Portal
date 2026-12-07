import { describe, expect, it } from 'vitest';
import { birthDateProblem, formatDateInput, isCompleteDate, parseNewChild } from './birthDate';

const TODAY = new Date('2026-12-07T12:00:00Z');

describe('birthDateProblem', () => {
  it('accepts real past and present calendar dates including leap days', () => {
    expect(birthDateProblem('2005-04-21', TODAY)).toBeNull();
    expect(birthDateProblem('2010-02-28', TODAY)).toBeNull();
    expect(birthDateProblem('2024-02-29', TODAY)).toBeNull();
    expect(birthDateProblem('2026-12-07', TODAY)).toBeNull();
  });

  it('rejects impossible calendar dates like 2010-02-30 with plain text', () => {
    expect(birthDateProblem('2010-02-30', TODAY)).toBe('That date doesn’t exist.');
    expect(birthDateProblem('2018-02-30', TODAY)).toBe('That date doesn’t exist.');
    expect(birthDateProblem('2023-02-29', TODAY)).toBe('That date doesn’t exist.');
    expect(birthDateProblem('2010-04-31', TODAY)).toBe('That date doesn’t exist.');
    expect(birthDateProblem('2010-13-01', TODAY)).toBe('That date doesn’t exist.');
  });

  it('rejects future dates with plain text', () => {
    expect(birthDateProblem('2026-12-08', TODAY)).toBe('That date is in the future.');
    expect(birthDateProblem('2028-01-01', TODAY)).toBe('That date is in the future.');
  });

  it('rejects incomplete or implausibly old dates', () => {
    expect(birthDateProblem('2010-02', TODAY)).toBe('Check your birth date: year, month, day.');
    expect(birthDateProblem('1850-01-01', TODAY)).toBe('Check your birth date: year, month, day.');
  });
});

describe('formatDateInput and isCompleteDate', () => {
  it('formats typed digits into YYYY-MM-DD and checks full length', () => {
    expect(formatDateInput('20100228')).toBe('2010-02-28');
    expect(isCompleteDate('2010-02-28')).toBe(true);
    expect(isCompleteDate('2010-02')).toBe(false);
  });
});

describe('parseNewChild', () => {
  it('returns plain text instead of "Invalid ISO date" for impossible child birth dates', () => {
    const result = parseNewChild(
      { firstName: 'Maya', lastInitial: 'k', birthDate: '2018-02-30' },
      TODAY,
    );
    expect(result).toEqual({ ok: false, error: 'That date doesn’t exist.' });
  });

  it('rejects future dates and 13+ children with plain messages', () => {
    expect(
      parseNewChild({ firstName: 'Maya', lastInitial: 'k', birthDate: '2027-05-01' }, TODAY),
    ).toEqual({ ok: false, error: 'That date is in the future.' });

    const teen = parseNewChild(
      { firstName: 'Maya', lastInitial: 'k', birthDate: '2010-05-01' },
      TODAY,
    );
    expect(teen.ok).toBe(false);
    if (!teen.ok) expect(teen.error).toMatch(/13 and over/);
  });

  it('parses a valid under-13 child', () => {
    expect(
      parseNewChild({ firstName: ' Maya ', lastInitial: 'k', birthDate: '2018-06-02' }, TODAY),
    ).toEqual({
      ok: true,
      data: { firstName: 'Maya', lastInitial: 'K', birthDate: '2018-06-02' },
    });
  });
});
