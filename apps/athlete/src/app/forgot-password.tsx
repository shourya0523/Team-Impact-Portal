import { createURL } from 'expo-linking';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { requestPasswordReset } from '@/api/auth';
import { StatusNote, TopBar } from '@/components/stage';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, makeStyles } from '@/ui';

/**
 * "/forgot-password": asks the API to email a reset link that opens `/reset-password`. The answer
 * is the same whether or not the address has an account, so this screen never says which. The mock
 * API (`flags.devSignIn`) has no passwords, so it sends you to its role picker.
 */
export default function ForgotPassword() {
  const styles = useStyles();
  const { devSignIn } = useRole();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (devSignIn) return <Redirect href="/dev-sign-in" />;

  const submit = () => {
    if (!email.includes('@')) return;
    setSending(true);
    setError(null);
    requestPasswordReset(email.trim(), createURL('/reset-password'))
      .then(
        () => setSentTo(email.trim()),
        (e: Error) => setError(e.message),
      )
      .finally(() => setSending(false));
  };

  return (
    <Screen
      flush
      title="Reset your password"
      bar={<TopBar back="Sign in" logo fallback="/sign-in" />}
      footer={
        sentTo ? (
          <Button label="Back to sign in" onPress={() => router.replace('/sign-in')} />
        ) : (
          <Button
            label={sending ? 'Sending…' : 'Email me a link'}
            disabled={!email.includes('@') || sending}
            onPress={submit}
          />
        )
      }
    >
      <View style={styles.page}>
        <FlowTitle text="Forgot your password?" accent="password?" />
        {sentTo ? (
          <Col>
            <StatusNote icon="info" tone="ink">
              If {sentTo} has a Team IMPACT account, a link to choose a new password is on its way.
              It works for 30 minutes.
            </StatusNote>
          </Col>
        ) : (
          <Col>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoComplete="email"
              keyboardType="email-address"
              autoCapitalize="none"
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
