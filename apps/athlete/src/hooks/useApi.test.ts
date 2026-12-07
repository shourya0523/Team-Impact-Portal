import { describe, expect, it } from 'vitest';
import { trackRequest } from './trackRequest';

describe('useApi request guard', () => {
  it('rejects an older request as soon as a newer one starts', () => {
    const latest = { current: 0 };
    const older = trackRequest(latest);
    expect(older.isCurrent()).toBe(true);

    const newer = trackRequest(latest);
    expect(older.isCurrent()).toBe(false);
    expect(newer.isCurrent()).toBe(true);
  });

  it('invalidates canceled requests without bringing older ones back', () => {
    const latest = { current: 0 };
    const older = trackRequest(latest);
    const newer = trackRequest(latest);
    older.cancel();
    expect(newer.isCurrent()).toBe(true);
    newer.cancel();
    expect(newer.isCurrent()).toBe(false);
    expect(older.isCurrent()).toBe(false);
  });
});
