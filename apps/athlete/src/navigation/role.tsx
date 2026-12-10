import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Me, Role } from '@team-impact/contracts';
import { api } from '@/api';
// Also registers the stored native session with every API call (before the first `/me` below).
import '@/api/auth';

interface RoleState {
  role: Role | null;
  setRole: (r: Role | null) => void;
  /** The signed-in account once the API has said who it is. */
  me: Me | null;
  setMe: (me: Me | null) => void;
  /** False until the first `/me` and flags checks return, so a reload doesn't bounce to welcome. */
  ready: boolean;
  /**
   * True only on the mock API (`MOCK_API=1`, `flags.devSignIn`): sign in by picking a role at
   * `/dev-sign-in`. Otherwise sign-in is email and password (Better Auth, `/sign-in`).
   */
  devSignIn: boolean;
  /**
   * True only on the demo app (`DEMO_MODE=1`, `flags.demo`, docs/demo-mode-plan.md): people pick
   * a persona on the portal's sign-in page, and this app is served beside it at `/app`.
   */
  demo: boolean;
  /** Ends the session (mock or real), forgets the account, even if the API can't be reached. */
  signOut: () => Promise<void>;
}

const RoleContext = createContext<RoleState | null>(null);

export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [devSignIn, setDevSignIn] = useState(false);
  const [demo, setDemo] = useState(false);
  const [ready, setReady] = useState(false);

  // Ask the API who the stored session belongs to on start, and whether it's the mock.
  useEffect(() => {
    let live = true;
    const who = api.me().then(
      (m) => {
        if (!live) return;
        setMe((cur) => cur ?? m);
        setRole((cur) => cur ?? m.role);
      },
      () => undefined, // signed out
    );
    // If flags can't load, assume the real API: the dev sign-in only exists on the mock.
    const flags = api.flags().then(
      (f) => {
        if (!live) return;
        setDevSignIn(f.devSignIn === true);
        setDemo(f.demo === true);
      },
      () => undefined,
    );
    void Promise.all([who, flags]).finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const signOut = useCallback(async () => {
    // Started first: it stops pushes to this phone while the session still exists.
    const ended = api.signOut(devSignIn).catch(() => undefined);
    setMe(null);
    setRole(null);
    await ended;
  }, [devSignIn]);

  return (
    <RoleContext.Provider value={{ role, setRole, me, setMe, ready, devSignIn, demo, signOut }}>
      {children}
    </RoleContext.Provider>
  );
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error('useRole must be inside RoleProvider');
  return ctx;
}
