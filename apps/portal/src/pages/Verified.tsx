import { Link, useSearchParams } from 'react-router';
import { Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

/**
 * "/verified": where the emailed verification link lands once the API has checked it. Better Auth
 * adds `?error=…` when the link was bad or expired. Signing in again with an unverified address
 * sends a fresh link, so that's the way on either way. On staging the athlete app's links land
 * here too (its web build isn't hosted yet), hence the note for app users.
 */
export const VerifiedPage = () => {
  const [params] = useSearchParams();
  const failed = params.has('error');
  return (
    <SignedOut
      headline={failed ? 'That link didn’t work.' : 'Your email is verified.'}
      mark={failed ? 'didn’t work' : 'verified'}
      note="Athletes, families and coaches: sign in on the Team Impact app."
      label={failed ? 'Verification failed' : 'Email verified'}
    >
      <div className="ti-form-body">
        <Pill
          label={failed ? 'Link expired or already used' : 'Verified'}
          tone={failed ? 'attention' : 'act'}
        />
        <Text as="h2" variant="display" size="md">
          {failed ? 'Ask for a new link' : 'You can sign in now'}
        </Text>
        <Text color="secondary">
          {failed
            ? 'Verification links work for 24 hours. Sign in with your email and password and we’ll send you a fresh one.'
            : 'Sign in with your work email and the password you chose.'}
        </Text>
      </div>
      <div className="ti-form-foot">
        <span />
        <Link to="/sign-in" className="ti-button ti-button--primary ti-button--sm">
          Sign in
        </Link>
      </div>
    </SignedOut>
  );
};
