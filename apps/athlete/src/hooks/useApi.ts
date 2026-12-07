import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { trackRequest } from './trackRequest';

export type Loadable<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

const useApiState = <T>(load: () => Promise<T>, deps: unknown[], loadOnMount: boolean) => {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const run = useCallback(load, deps);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const request = trackRequest(latest);
    run().then(
      (data) => {
        if (request.isCurrent()) setState({ status: 'ready', data });
      },
      (error: Error) => {
        if (request.isCurrent()) setState({ status: 'error', error });
      },
    );
    return request.cancel;
  }, [run]);

  // New inputs reset to loading. Manual reloads and repeat focuses keep the previous answer.
  useEffect(() => {
    setState((prev) => (prev.status === 'loading' ? prev : { status: 'loading' }));
    if (loadOnMount) reload();
    return () => {
      latest.current++;
    };
  }, [reload, loadOnMount]);

  return { state, reload };
};

/** Loads on mount and input changes. Call `reload` to refresh after a write or pull to refresh. */
export const useApi = <T>(load: () => Promise<T>, deps: unknown[] = []) =>
  useApiState(load, deps, true);

/** Loads on initial focus and every return to the screen. */
export const useFocusedApi = <T>(load: () => Promise<T>, deps: unknown[] = []) => {
  const result = useApiState(load, deps, false);
  useFocusEffect(result.reload);
  return result;
};
