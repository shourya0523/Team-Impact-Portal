import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { auth, authMessage } from '@/api/auth';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { StatusNote, TopBar } from '@/components/stage';
import { Button, makeStyles } from '@/ui';

/**
 * "/reset-password?token=…": where the emailed reset link lands once the API has checked it
 * (`?error=…` when it was bad or expired). A new password signs the account out everywhere.
 */
export default function ResetPassword() {
  const styles = useStyles();
  const { token, error: linkError } = useLocalSearchParams<{ token?: string; error?: string }>();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const usable = Boolean(token) && !linkError;
  const ready = usable && password.length >= 12 && again === password;

  const submit = async () => {
    if (!ready || !token) return;
    setBusy(true);
    setError(null);
    try {
      await auth.resetPassword(token, password);
      setDone(true);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      flush
      title="Choose a new password"
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={
        done || !usable ? (
          <Button
            label={done ? 'Sign in' : 'Email me a new link'}
            onPress={() => router.replace(done ? '/sign-in' : '/forgot-password')}
          />
        ) : (
          <Button
            label={busy ? 'Saving…' : 'Change password'}
            disabled={!ready || busy}
            onPress={submit}
          />
        )
      }
    >
      <View style={styles.page}>
        <FlowTitle text="Choose a new password" accent="new" />
        {done ? (
          <Col>
            <StatusNote icon="info" tone="ink">
              Password changed. You’re signed out on every device: sign in with the new one.
            </StatusNote>
          </Col>
        ) : !usable ? (
          <Col>
            <ErrorText>That link has expired or was already used. Ask for a new one.</ErrorText>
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
              state={again && again !== password ? 'error' : undefined}
              onSubmitEditing={submit}
            />
          </Col>
        )}
        {error && (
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
