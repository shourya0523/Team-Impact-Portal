import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useApi } from './useApi';

/** A load whose answers the test hands out one at a time, in any order. */
const controlled = () => {
  const pending: ((value: string) => void)[] = [];
  const load = () => new Promise<string>((resolve) => pending.push(resolve));
  return { load, pending };
};

describe('useApi', () => {
  it('ignores an older load that answers after a newer refresh', async () => {
    const { load, pending } = controlled();
    const { result } = renderHook(() => useApi(load));
    expect(pending).toHaveLength(1); // the first load, still out

    let refreshed: Promise<void> | undefined;
    act(() => {
      refreshed = result.current.refresh();
    });
    await act(async () => {
      pending[1]!('fresh');
      await refreshed;
    });
    expect(result.current.state).toEqual({ status: 'ready', data: 'fresh' });

    await act(async () => {
      pending[0]!('stale');
      await Promise.resolve();
    });
    expect(result.current.state).toEqual({ status: 'ready', data: 'fresh' });
  });

  it('ignores an older refresh that answers after a newer reload', async () => {
    const { load, pending } = controlled();
    const { result } = renderHook(() => useApi(load));
    await act(async () => {
      pending[0]!('first');
      await Promise.resolve();
    });

    act(() => {
      void result.current.refresh();
    });
    act(() => {
      result.current.reload();
    });
    await act(async () => {
      pending[2]!('newest');
      await Promise.resolve();
    });
    await act(async () => {
      pending[1]!('older');
      await Promise.resolve();
    });
    expect(result.current.state).toEqual({ status: 'ready', data: 'newest' });
  });
});
