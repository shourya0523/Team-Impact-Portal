// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A stand-in for expo-router's focus effect: it runs on mount if the screen starts focused
 * and each time `refocus()` is called.
 */
const nav = vi.hoisted(() => ({ initiallyFocused: true, listeners: new Set<() => void>() }));
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => {
    useEffect(() => {
      if (nav.initiallyFocused) effect();
      nav.listeners.add(effect);
      return () => void nav.listeners.delete(effect);
    }, [effect]);
  },
}));
const refocus = () => act(() => nav.listeners.forEach((run) => run()));

import { useApi, useFocusedApi } from './useApi';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (e: Error) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  nav.initiallyFocused = true;
  nav.listeners.clear();
});
afterEach(cleanup);

describe.each([
  ['useApi', useApi],
  ['useFocusedApi', useFocusedApi],
])('%s', (_name, hook) => {
  it('loads, then keeps the old data while a manual reload is in flight', async () => {
    const calls: Deferred<string>[] = [];
    const load = vi.fn(() => {
      const d = deferred<string>();
      calls.push(d);
      return d.promise;
    });
    const { result } = renderHook(() => hook(load));
    expect(result.current.state.status).toBe('loading');
    await act(async () => calls[0]!.resolve('first'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'first' });

    act(() => void result.current.reload());
    expect(result.current.state).toEqual({ status: 'ready', data: 'first' });
    await act(async () => calls[1]!.resolve('second'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'second' });
  });

  it('goes back to loading when its inputs change', async () => {
    const load = vi.fn((id: string) => Promise.resolve(id));
    const { result, rerender } = renderHook(({ id }) => hook(() => load(id), [id]), {
      initialProps: { id: 'a' },
    });
    await act(async () => {});
    expect(result.current.state).toEqual({ status: 'ready', data: 'a' });

    const pending = deferred<string>();
    load.mockReturnValueOnce(pending.promise);
    rerender({ id: 'b' });
    expect(result.current.state.status).toBe('loading');
    await act(async () => pending.resolve('b'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'b' });
  });

  it('drops an older answer that arrives after a newer one', async () => {
    const calls: Deferred<string>[] = [];
    const { result } = renderHook(() =>
      hook(() => {
        const d = deferred<string>();
        calls.push(d);
        return d.promise;
      }),
    );
    act(() => void result.current.reload());
    const [older, newer] = [calls[calls.length - 2]!, calls[calls.length - 1]!];
    await act(async () => newer.resolve('new'));
    await act(async () => older.resolve('old'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'new' });
  });

  it('drops an older error that arrives after a newer answer', async () => {
    const calls: Deferred<string>[] = [];
    const { result } = renderHook(() =>
      hook(() => {
        const d = deferred<string>();
        calls.push(d);
        return d.promise;
      }),
    );
    act(() => void result.current.reload());
    await act(async () => calls[calls.length - 1]!.resolve('new'));
    await act(async () => calls[calls.length - 2]!.reject(new Error('late failure')));
    expect(result.current.state).toEqual({ status: 'ready', data: 'new' });
  });

  it('ignores an answer that arrives after the screen is gone', async () => {
    // React 19 no longer warns about this, so all that can be seen is that nothing throws or logs.
    const pending = deferred<string>();
    const { unmount } = renderHook(() => hook(() => pending.promise));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    unmount();
    await act(async () => pending.resolve('too late'));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('drops the answer to the old inputs once the inputs have changed', async () => {
    const old = deferred<string>();
    const load = vi.fn((id: string) => (id === 'a' ? old.promise : new Promise<string>(() => {})));
    const { result, rerender } = renderHook(({ id }) => hook(() => load(id), [id]), {
      initialProps: { id: 'a' },
    });
    rerender({ id: 'b' });
    await act(async () => old.resolve('answer for a'));
    expect(result.current.state.status).toBe('loading');
  });
});

describe('useApi loading', () => {
  it('fetches once on mount, and not again on a focus event it does not listen to', async () => {
    const load = vi.fn(() => Promise.resolve('x'));
    renderHook(() => useApi(load));
    await act(async () => {});
    refocus();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('useFocusedApi loading', () => {
  it('loads on mount even if the screen never gets focus', async () => {
    nav.initiallyFocused = false;
    const load = vi.fn(() => Promise.resolve('one'));
    const { result } = renderHook(() => useFocusedApi(load));

    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
  });

  it('uses the pending mount load when the screen first gets focus', async () => {
    nav.initiallyFocused = false;
    const pending = deferred<string>();
    const load = vi.fn(() => pending.promise);
    const { result } = renderHook(() => useFocusedApi(load));

    expect(load).toHaveBeenCalledTimes(1);
    refocus();
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve('one'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
  });

  it('refreshes on first focus after the mount load settles and keeps the old data', async () => {
    nav.initiallyFocused = false;
    const pending = deferred<string>();
    const load = vi.fn(() => pending.promise).mockResolvedValueOnce('one');
    const { result } = renderHook(() => useFocusedApi(load));

    await act(async () => {});
    refocus();
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => pending.resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('fetches once on the first focus, not twice', async () => {
    const load = vi.fn(() => Promise.resolve('x'));
    const { result } = renderHook(() => useFocusedApi(load));
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: 'ready', data: 'x' });
  });

  it('fetches again each time the screen comes back into focus, keeping the old data', async () => {
    const calls: Deferred<string>[] = [];
    const { result } = renderHook(() =>
      useFocusedApi(() => {
        const d = deferred<string>();
        calls.push(d);
        return d.promise;
      }),
    );
    await act(async () => calls[0]!.resolve('one'));
    refocus();
    expect(calls).toHaveLength(2);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => calls[1]!.resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });
});
