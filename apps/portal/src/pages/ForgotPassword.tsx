import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { authClient, authErrorMessage } from '../api/auth';
import { offlineMessage } from './RealAuth';
import { Button, Input, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

/**
 * "/forgot-password": asks the API to email a reset link. The answer is the same whether or not
 * the address has an account, so this page never says which.
 */
export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.includes('@')) return;
    setBusy(true);
    setError(null);
    authClient
      .requestPasswordReset({
        email: email.trim(),
        redirectTo: `${window.location.origin}/reset-password`,
      })
      .then(
        ({ error: failure }) =>
          failure ? setError(authErrorMessage(failure)) : setSentTo(email.trim()),
        (err: unknown) => setError(offlineMessage(err)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <SignedOut
      headline="Reset your password."
      mark="Reset"
      note="Reset links work for 30 minutes and sign you out on every device."
      label="Reset your password"
    >
      {sentTo ? (
        <div className="ti-form-body">
          <Pill label="Check your inbox" live />
          <Text as="h2" variant="display" size="md">
            Check your inbox
          </Text>
          <Text color="secondary">
            If {sentTo} has a Team Impact account, a link to choose a new password is on its way.
          </Text>
        </div>
      ) : (
        <form onSubmit={submit} className="ti-form-body" noValidate>
          <Text as="h2" variant="display" size="md">
            Forgot your password?
          </Text>
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
          <Button
            type="submit"
            variant="primary"
            label={busy ? 'Sending…' : 'Email me a link'}
            size="lg"
            block
            disabled={!email.includes('@') || busy}
          />
          {error && (
            <Text role="alert" color="attention">
              {error}
            </Text>
          )}
        </form>
      )}
      <div className="ti-form-foot">
        <Link to="/sign-in" className="ti-link">
          Back to sign in
        </Link>
      </div>
    </SignedOut>
  );
};
