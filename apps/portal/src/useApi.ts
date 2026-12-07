import { useCallback, useEffect, useState } from 'react';

export type Loadable<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

/**
 * Loads once per change of `deps` and exposes `reload` for after a write (`refresh` to await it). Deliberately tiny: the
 * shell only reads, and a query library can replace it once screens need caching.
 */
export const useApi = <T>(load: () => Promise<T>, deps: unknown[] = []) => {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const run = useCallback(load, deps);

  const reload = useCallback(() => {
    let live = true;
    run().then(
      (data) => live && setState({ status: 'ready', data }),
      (error: Error) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [run]);

  /** Like `reload`, but resolves once the fresh data is shown, for an action to wait on. */
  const refresh = useCallback(
    () =>
      run().then(
        (data) => setState({ status: 'ready', data }),
        (error: Error) => setState({ status: 'error', error }),
      ),
    [run],
  );

  useEffect(reload, [reload]);
  return { state, reload, refresh };
};
