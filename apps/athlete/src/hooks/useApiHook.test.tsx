// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A stand-in for expo-router's focus effect. It runs while the screen is focused
 * and cleans up on blur, callback replacement, or unmount.
 */
const nav = vi.hoisted(() => ({
  focused: true,
  listeners: new Set<{ focus: () => void; blur: () => void }>(),
}));
vi.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    useEffect(() => {
      let cleanup: ReturnType<typeof effect>;
      const listener = {
        focus: () => {
          cleanup = effect();
        },
        blur: () => {
          cleanup?.();
          cleanup = undefined;
        },
      };
      if (nav.focused) listener.focus();
      nav.listeners.add(listener);
      return () => {
        listener.blur();
        nav.listeners.delete(listener);
      };
    }, [effect]);
  },
}));
const blur = () =>
  act(() => {
    nav.focused = false;
    nav.listeners.forEach((listener) => listener.blur());
  });
const refocus = () =>
  act(() => {
    if (nav.focused) return;
    nav.focused = true;
    nav.listeners.forEach((listener) => listener.focus());
  });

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
  nav.focused = true;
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
    blur();
    refocus();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('useFocusedApi loading', () => {
  it('loads on mount even if the screen never gets focus', async () => {
    nav.focused = false;
    const load = vi.fn(() => Promise.resolve('one'));
    const { result } = renderHook(() => useFocusedApi(load));

    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
  });

  it('uses the pending mount load when the screen first gets focus', async () => {
    nav.focused = false;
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
    nav.focused = false;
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
    blur();
    refocus();
    expect(calls).toHaveLength(2);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => calls[1]!.resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('ignores a refresh canceled by blur and keeps the previous data until refocus refreshes it', async () => {
    nav.focused = false;
    const canceled = deferred<string>();
    const latest = deferred<string>();
    const load = vi
      .fn(() => latest.promise)
      .mockResolvedValueOnce('one')
      .mockReturnValueOnce(canceled.promise);
    const { result } = renderHook(() => useFocusedApi(load));

    await act(async () => {});
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    refocus();
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });

    blur();
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => canceled.resolve('canceled answer'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });

    refocus();
    expect(load).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: 'ready', data: 'one' });
    await act(async () => latest.resolve('two'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'two' });
  });

  it('recovers from a mount load error on refocus', async () => {
    const error = new Error('mount load failed');
    const pending = deferred<string>();
    const load = vi.fn(() => pending.promise).mockRejectedValueOnce(error);
    const { result } = renderHook(() => useFocusedApi(load));

    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: 'error', error });

    blur();
    refocus();
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => pending.resolve('recovered'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'recovered' });
  });

  it('keeps the newest answer when inputs change while focused and the older answer arrives last', async () => {
    const older = deferred<string>();
    const newer = deferred<string>();
    const load = vi.fn((id: string) => (id === 'a' ? older.promise : newer.promise));
    const { result, rerender } = renderHook(({ id }) => useFocusedApi(() => load(id), [id]), {
      initialProps: { id: 'a' },
    });

    expect(load.mock.calls).toEqual([['a']]);
    rerender({ id: 'b' });
    expect(load.mock.calls).toEqual([['a'], ['b']]);
    expect(result.current.state).toEqual({ status: 'loading' });

    await act(async () => newer.resolve('answer for b'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'answer for b' });
    await act(async () => older.resolve('answer for a'));
    expect(result.current.state).toEqual({ status: 'ready', data: 'answer for b' });
  });
});
