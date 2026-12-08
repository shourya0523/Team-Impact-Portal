import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { trackRequest } from './trackRequest';

export type Loadable<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

const useApiState = <T>(load: () => Promise<T>, deps: unknown[], loadOnMount: boolean) => {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const run = useCallback(load, deps);
  const latest = useRef(0);
  const inFlight = useRef(false);

  const reload = useCallback(() => {
    const request = trackRequest(latest);
    inFlight.current = true;

    const settle = (next: Loadable<T>) => {
      if (!request.isCurrent()) return;
      inFlight.current = false;
      setState(next);
    };
    run().then(
      (data) => settle({ status: 'ready', data }),
      (error: Error) => settle({ status: 'error', error }),
    );
    return () => {
      if (!request.isCurrent()) return;
      inFlight.current = false;
      request.cancel();
    };
  }, [run]);

  // New inputs reset to loading. Manual reloads and repeat focuses keep the previous answer.
  useEffect(() => {
    setState((prev) => (prev.status === 'loading' ? prev : { status: 'loading' }));
    if (loadOnMount) reload();
    return () => {
      latest.current++;
      inFlight.current = false;
    };
  }, [reload, loadOnMount]);

  return { state, reload, inFlight };
};

/** Loads on mount and input changes. Call `reload` to refresh after a write or pull to refresh. */
export const useApi = <T>(load: () => Promise<T>, deps: unknown[] = []) => {
  const { state, reload } = useApiState(load, deps, true);
  return { state, reload };
};

/**
 * Loads on mount and input changes, even when the screen is unfocused. Focus refreshes the data
 * unless a request is already in flight for the current inputs. Manual reloads always start a request.
 */
export const useFocusedApi = <T>(load: () => Promise<T>, deps: unknown[] = []) => {
  const { state, reload, inFlight } = useApiState(load, deps, true);
  useFocusEffect(
    useCallback(() => {
      if (!inFlight.current) return reload();
    }, [inFlight, reload]),
  );
  return { state, reload };
};
