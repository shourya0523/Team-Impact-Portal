import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import type { Me, Role } from '@team-impact/contracts';
import { authMessage } from '../api/auth';
import { homeFor, isPortalRole, useSession } from '../session';
import { Button, InfoPill, Input, Text } from '../ui';
import { SignedOut } from './SignedOut';

const CHOICES: { role: Role; title: string; who: string; detail: string }[] = [
  {
    role: 'recruiter',
    title: 'Recruiter',
    who: 'Elena Ward · Northbeam Capital',
    detail: 'Search athletes, open Impact Cards, keep shared lists.',
  },
  {
    role: 'staff',
    title: 'Team Impact staff',
    who: 'Maya Chen · Team Impact',
    detail: 'Teams, companies, moderation tickets and communities.',
  },
];

const NOT_FOR_PORTAL = 'The portal is for recruiters and staff. Use the Team Impact app.';

/** Where to go once signed in: back where they were sent from, or their role's home. */
const useLanding = () => {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return (signedIn: Me) => navigate(from ?? homeFor(signedIn.role), { replace: true });
};

/** Email and password, through Better Auth (docs/auth.md). */
const PasswordSignIn = () => {
  const { me, signIn, signOut } = useSession();
  const land = useLanding();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setBusy(true);
    setError(null);
    signIn(email.trim(), password)
      .then(async (signedIn) => {
        if (isPortalRole(signedIn.role)) return land(signedIn);
        // Athletes, families and coaches have nothing here: don't leave them signed in.
        await signOut().catch(() => undefined);
        setError(NOT_FOR_PORTAL);
      })
      .catch((err: unknown) => {
        setPassword('');
        setError(authMessage(err));
      })
      .finally(() => setBusy(false));
  };

  return (
    <>
      <form onSubmit={submit} className="ti-form-body" noValidate>
        <Text as="h2" variant="display" size="md">
          Sign in
        </Text>
        <Input
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          required
        />
        <Input
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <Link to="/forgot-password" className="ti-link">
          Forgot your password?
        </Link>
        <Button
          type="submit"
          variant="primary"
          label={busy ? 'Signing in…' : 'Sign in'}
          size="lg"
          block
          disabled={!email || !password || busy}
        />
        {(error ?? (me && !isPortalRole(me.role) ? NOT_FOR_PORTAL : null)) && (
          <Text role="alert" color="attention">
            {error ?? NOT_FOR_PORTAL}
          </Text>
        )}
      </form>
      <div className="ti-form-foot">
        <Text color="secondary">Recruiter at a partner company?</Text>
        <Link to="/sign-up" className="ti-button ti-button--secondary ti-button--sm">
          Create an account
        </Link>
      </div>
    </>
  );
};

/**
 * Only when the API runs on mocks (`flags.devSignIn`): no passwords, pick a role and you're
 * signed in as its fixture user. Never shown against the real API, which doesn't have it.
 */
const DevSignIn = () => {
  const { me, devSignIn } = useSession();
  const land = useLanding();
  const [error, setError] = useState<string | null>(null);

  const choose = (role: Role) => devSignIn(role).then(land, (e: Error) => setError(e.message));

  return (
    <>
      <div className="ti-form-body">
        <div className="ti-row ti-row--nowrap">
          <Text as="h2" variant="display" size="md" className="ti-grow">
            Sign in as
          </Text>
          <InfoPill label="Mock data · no password">
            While the API runs on mocks there are no passwords: pick a role and you are signed in as
            its sample user.
          </InfoPill>
        </div>
        {CHOICES.map((c) => (
          <button
            key={c.role}
            type="button"
            className="ti-choice ti-glass"
            onClick={() => choose(c.role)}
          >
            <Text as="span" variant="title">
              {c.title}
            </Text>
            <Text as="span">{c.who}</Text>
            <Text as="span" variant="caption" color="muted">
              {c.detail}
            </Text>
          </button>
        ))}
        {me && !isPortalRole(me.role) && (
          <Text role="alert" color="attention">
            {NOT_FOR_PORTAL}
          </Text>
        )}
        {error && (
          <Text role="alert" color="attention">
            {error}. Is the API running with MOCK_API=1?
          </Text>
        )}
      </div>
      <div className="ti-form-foot">
        <Text color="secondary">Recruiter at a partner company?</Text>
        <Link to="/sign-up" className="ti-button ti-button--secondary ti-button--sm">
          Create an account
        </Link>
      </div>
    </>
  );
};

/** "/sign-in": email and password, or the mock API's role picker in development. */
export const SignInPage = () => {
  const { me, flags } = useSession();

  if (me && isPortalRole(me.role)) return <Navigate to={homeFor(me.role)} replace />;

  return (
    <SignedOut
      headline="Find athletes who show up for their team."
      mark="show up"
      pills={['Published Impact Cards', 'Open to recruiting only']}
      note="For recruiters at partner companies and for Team Impact staff. Athletes, families and coaches use the app."
      label="Sign in"
    >
      {/* Wait for the flags: showing the wrong form for a moment would be worse than none. */}
      {flags && (flags.devSignIn ? <DevSignIn /> : <PasswordSignIn />)}
    </SignedOut>
  );
};
