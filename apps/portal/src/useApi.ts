import { useCallback, useEffect, useRef, useState } from 'react';

export type Loadable<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

/**
 * Loads once per change of `deps` and exposes `reload` for after a write (`refresh` to await it).
 * Deliberately tiny: the shell only reads, and a query library can replace it once screens need
 * caching.
 */
export const useApi = <T>(load: () => Promise<T>, deps: unknown[] = []) => {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const run = useCallback(load, deps);

  // Each load takes a number; only the newest one may set the state, so an older reload that
  // answers late never overwrites what a newer refresh showed.
  const latest = useRef(0);
  const settle = useCallback(
    (live: () => boolean) => {
      const id = ++latest.current;
      const current = () => live() && id === latest.current;
      return run().then(
        (data) => {
          if (current()) setState({ status: 'ready', data });
        },
        (error: Error) => {
          if (current()) setState({ status: 'error', error });
        },
      );
    },
    [run],
  );

  const reload = useCallback(() => {
    let live = true;
    void settle(() => live);
    return () => {
      live = false;
    };
  }, [settle]);

  /** Like `reload`, but resolves once the fresh data is shown, for an action to wait on. */
  const refresh = useCallback(() => settle(() => true), [settle]);

  useEffect(reload, [reload]);
  return { state, reload, refresh };
};
