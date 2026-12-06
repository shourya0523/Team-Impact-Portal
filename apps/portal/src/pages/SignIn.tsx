import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import type { Role } from '@team-impact/contracts';
import { homeFor, isPortalRole, useSession } from '../session';
import { InfoPill, Text } from '../ui';
import { PasswordSignIn } from './RealAuth';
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

/**
 * "/sign-in": email and password, or the mock API's role picker in development. The API decides
 * (`flags.devSignIn`); until the flags load nothing shows, since the wrong form for a moment would
 * be worse than none.
 */
export const SignInPage = () => {
  const { flags } = useSession();
  if (!flags) return null;
  return flags.devSignIn ? <DevSignInPage /> : <PasswordSignIn />;
};

/**
 * Only when the API runs on mocks (`flags.devSignIn`): no passwords, pick a role and you're signed
 * in as its fixture user. Never shown against the real API, which doesn't have it.
 */
const DevSignInPage = () => {
  const { me, signIn } = useSession();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [error, setError] = useState<string | null>(null);

  if (me && isPortalRole(me.role)) return <Navigate to={homeFor(me.role)} replace />;

  const choose = (role: Role) =>
    signIn(role).then(
      (signedIn) => navigate(from ?? homeFor(signedIn.role), { replace: true }),
      (e: Error) => setError(e.message),
    );

  return (
    <SignedOut
      headline="Find athletes who show up for their team."
      mark="show up"
      pills={['Published Impact Cards', 'Open to recruiting only']}
      note="For recruiters at partner companies and for Team Impact staff. Athletes, families and coaches use the app."
      label="Sign in"
    >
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
            The portal is for recruiters and staff. Use the Team Impact app.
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
    </SignedOut>
  );
};
