import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  CURRENT_TERMS_VERSION,
  type FeatureFlags,
  type Me,
  mustSetUpTwoFactor,
  type Role,
} from '@team-impact/contracts';
import { api } from './api';
import {
  authClient,
  authErrorMessage,
  type SecondStep,
  verifyAuthenticatorCode,
  verifyBackupCode,
  verifyEmailCode,
} from './api/auth';

/** How a sign-in's second step is answered. */
export type CodeKind = 'email' | 'app' | 'backup';

interface Session {
  /** `undefined` while the first `/me` is in flight; `null` when signed out. */
  me: Me | null | undefined;
  flags: FeatureFlags | undefined;
  /**
   * True when the legal text changed since the signed-in account accepted it: the portal shows
   * the new text and nothing else until they accept (TI-107). `undefined` while asking.
   */
  mustAcceptTerms: boolean | undefined;
  acceptTerms: () => Promise<void>;
  /** Mock API only (`flags.devSignIn`): sign in as a role's fixture user. */
  signIn: (role: Role) => Promise<Me>;
  /**
   * Real sign-in (the real API, `flags.devSignIn` off). Throws an Error whose message is ready for the form. When the
   * account has two-factor sign-in on (every recruiter), resolves to the second steps it offers:
   * finish with `signInWithCode`.
   */
  signInWithPassword: (email: string, password: string) => Promise<Me | { steps: SecondStep[] }>;
  /** The second step: the emailed code, the authenticator app's, or a backup code. */
  signInWithCode: (code: string, kind: CodeKind) => Promise<Me>;
  /** Reads `/me` again (after setting up or removing an authenticator app). */
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

/** Reads the signed cookie's session once on load; sign-in and sign-out keep it in step. */
export const SessionProvider = ({ children }: { children: ReactNode }) => {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [flags, setFlags] = useState<FeatureFlags>();
  const [mustAcceptTerms, setMustAcceptTerms] = useState<boolean>();

  useEffect(() => {
    // A 401 means signed out; any other failure also shows sign-in, with the API's error there.
    api.me().then(setMe, () => setMe(null));
    // If flags can't load, keep both gated features hidden rather than guessing they're on.
    api
      .flags()
      .then(setFlags, () => setFlags({ identitySearch: false, medicalCommunities: false }));
  }, []);

  // Asked again for each account that signs in. If the API can't say, the portal carries on: it
  // still refuses a stale version wherever one is sent.
  // Not for a recruiter found with two-factor sign-in off: the API refuses everything but `/me`.
  const meId = me && !mustSetUpTwoFactor(me) ? me.id : undefined;
  useEffect(() => {
    setMustAcceptTerms(undefined);
    if (!meId) return;
    let live = true;
    api.termsStatus().then(
      (status) => live && setMustAcceptTerms(status.mustAccept),
      () => live && setMustAcceptTerms(false),
    );
    return () => {
      live = false;
    };
  }, [meId]);

  const acceptTerms = useCallback(async () => {
    const status = await api.acceptTerms({
      acceptTerms: true,
      termsVersion: CURRENT_TERMS_VERSION,
    });
    setMustAcceptTerms(status.mustAccept);
  }, []);

  const signIn = useCallback(async (role: Role) => {
    const signedIn = await api.devSignIn(role);
    setMe(signedIn);
    return signedIn;
  }, []);

  /** Reads the new session's account; only recruiters and staff stay signed in. */
  const startSession = useCallback(async () => {
    const signedIn = await api.me().catch(() => {
      throw new Error('Could not start your session. Try again.');
    });
    if (!isPortalRole(signedIn.role)) {
      // The portal is for recruiters and staff: don't leave an athlete's session behind.
      await authClient.signOut();
      throw new Error('The portal is for recruiters and staff. Use the Team Impact app.');
    }
    setMe(signedIn);
    return signedIn;
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<Me | { steps: SecondStep[] }> => {
      const { data, error } = await authClient.signIn.email({ email, password });
      if (error) throw new Error(authErrorMessage(error));
      // Two-factor sign-in is on: no session yet, until a code checks out.
      if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) {
        const offered = (data as { twoFactorMethods?: string[] }).twoFactorMethods ?? [];
        const steps = offered.filter((m): m is SecondStep => m === 'otp' || m === 'totp');
        return { steps: steps.length ? steps : ['otp'] };
      }
      return startSession();
    },
    [startSession],
  );

  const signInWithCode = useCallback(
    async (code: string, kind: CodeKind) => {
      const verify = {
        email: verifyEmailCode,
        app: verifyAuthenticatorCode,
        backup: verifyBackupCode,
      };
      await verify[kind](code);
      return startSession();
    },
    [startSession],
  );

  const refreshMe = useCallback(async () => {
    setMe(await api.me());
  }, []);

  // The mock API keeps its own sign-out; the real one is Better Auth's.
  const devMode = flags?.devSignIn === true;
  const signOut = useCallback(async () => {
    if (devMode) await api.signOut();
    else await authClient.signOut();
    setMe(null);
  }, [devMode]);

  return (
    <SessionContext.Provider
      value={{
        me,
        flags,
        mustAcceptTerms,
        acceptTerms,
        signIn,
        signInWithPassword,
        signInWithCode,
        refreshMe,
        signOut,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = () => {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be inside SessionProvider');
  return session;
};

/** The portal is for recruiters and Team Impact staff; everyone else uses the app. */
export const PORTAL_ROLES = ['recruiter', 'staff'] as const satisfies readonly Role[];
export const isPortalRole = (role: Role) => (PORTAL_ROLES as readonly Role[]).includes(role);

/** Where each portal role lands after signing in. */
export const homeFor = (role: Role) => (role === 'staff' ? '/staff/teams' : '/recruiter/search');
