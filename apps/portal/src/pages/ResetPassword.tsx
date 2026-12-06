import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { authClient, authErrorMessage } from '../api/auth';
import { offlineMessage } from './RealAuth';
import { Button, Input, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

/**
 * "/reset-password?token=…": where the emailed reset link lands once the API has checked it
 * (`?error=…` when it was bad or expired). Choosing a password signs the account out everywhere.
 */
export const ResetPasswordPage = () => {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  /** The API refused the token when the password was sent (`INVALID_TOKEN`): stale or used. */
  const [expired, setExpired] = useState(false);

  const mismatch = again.length > 0 && again !== password;
  const ready = Boolean(token) && password.length >= 12 && again === password;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !token) return;
    setBusy(true);
    setError(null);
    authClient
      .resetPassword({ token, newPassword: password })
      .then(
        ({ error: failure }) => {
          if (!failure) return setDone(true);
          if ((failure as { code?: string }).code === 'INVALID_TOKEN') setExpired(true);
          else setError(authErrorMessage(failure));
        },
        (err: unknown) => setError(offlineMessage(err)),
      )
      .finally(() => setBusy(false));
  };

  const body = done ? (
    <div className="ti-form-body">
      <Pill label="Password changed" tone="act" />
      <Text as="h2" variant="display" size="md">
        Password changed
      </Text>
      <Text color="secondary">
        You’re signed out on every device. Sign in with your new password.
      </Text>
    </div>
  ) : !token || params.has('error') || expired ? (
    <div className="ti-form-body">
      <Pill label="Link expired or already used" tone="attention" />
      <Text as="h2" variant="display" size="md">
        Ask for a new link
      </Text>
      <Text color="secondary">Reset links work once, for 30 minutes.</Text>
      <Link to="/forgot-password" className="ti-link">
        Email me a new link
      </Link>
    </div>
  ) : (
    <form onSubmit={submit} className="ti-form-body" noValidate>
      <Text as="h2" variant="display" size="md">
        Choose a new password
      </Text>
      <Input
        label="New password (12 characters or more)"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        required
      />
      <Input
        label="Same password again"
        type="password"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        autoComplete="new-password"
        required
        error={mismatch ? 'The passwords don’t match.' : undefined}
      />
      <Button
        type="submit"
        variant="primary"
        label={busy ? 'Saving…' : 'Change password'}
        size="lg"
        block
        disabled={!ready || busy}
      />
      {error && (
        <Text role="alert" color="attention">
          {error}
        </Text>
      )}
    </form>
  );

  return (
    <SignedOut
      headline="Choose a new password."
      mark="new"
      note="Changing your password signs you out on every device."
      label="Choose a new password"
    >
      {body}
      <div className="ti-form-foot">
        <span />
        <Link to="/sign-in" className="ti-button ti-button--secondary ti-button--sm">
          Sign in
        </Link>
      </div>
    </SignedOut>
  );
};
