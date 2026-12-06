import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { AuthProblem, resetPassword } from '@/api/auth';
import { StatusNote, TopBar } from '@/components/stage';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, makeStyles } from '@/ui';

/**
 * "/reset-password?token=…": where the emailed link ends once the API has checked it. A dead link
 * arrives as `?error=…` and a stale token is refused again when the new password is sent
 * (`INVALID_TOKEN`); both offer a new link. Saving signs the account out everywhere.
 */
export default function ResetPassword() {
  const styles = useStyles();
  const { devSignIn } = useRole();
  const { token, error: linkError } = useLocalSearchParams<{ token?: string; error?: string }>();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(Boolean(linkError) || !token);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // The mock API (`flags.devSignIn`) has no passwords.
  if (devSignIn) return <Redirect href="/dev-sign-in" />;

  const mismatch = again.length > 0 && again !== password;

  const submit = () => {
    if (!token) return;
    setSending(true);
    setError(null);
    resetPassword(token, password).then(
      () => setDone(true),
      (e: Error) => {
        if (e instanceof AuthProblem && e.code === 'INVALID_TOKEN') setExpired(true);
        setError(e.message);
        setSending(false);
      },
    );
  };

  const footer = done ? (
    <Button label="Sign in" onPress={() => router.replace('/sign-in')} />
  ) : expired ? (
    <Button label="Send a new link" onPress={() => router.replace('/forgot-password')} />
  ) : (
    <Button
      label={sending ? 'Saving…' : 'Change password'}
      disabled={password.length < 12 || mismatch || !again || sending}
      onPress={submit}
    />
  );

  return (
    <Screen
      flush
      title="Choose a new password"
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={footer}
    >
      <View style={styles.page}>
        <FlowTitle
          text={done ? 'Password changed' : expired ? 'This link no longer works' : 'New password'}
          accent={done ? 'changed' : expired ? 'no longer' : 'password'}
        />
        {done ? (
          <Col>
            <StatusNote icon="info" tone="ink">
              You were signed out everywhere. Sign in with the new one.
            </StatusNote>
          </Col>
        ) : expired ? (
          <Col>
            <StatusNote icon="info" tone="ink">
              Reset links expire after 30 minutes and work once. Ask for a new one.
            </StatusNote>
          </Col>
        ) : (
          <Col gap="md">
            <Field
              label="New password (12 characters or more)"
              value={password}
              onChangeText={setPassword}
              autoComplete="new-password"
              secureTextEntry
            />
            <Field
              label="Same password again"
              value={again}
              onChangeText={setAgain}
              autoComplete="new-password"
              secureTextEntry
              state={mismatch ? 'error' : undefined}
            />
            {mismatch && <ErrorText>The passwords don’t match.</ErrorText>}
          </Col>
        )}
        {error && !expired && (
          <Col>
            <ErrorText>{error}</ErrorText>
          </Col>
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
}));
