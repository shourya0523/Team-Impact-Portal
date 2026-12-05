import { createURL } from 'expo-linking';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { requestPasswordReset } from '@/api/auth';
import { REAL_AUTH } from '@/api/config';
import { StatusNote, TopBar } from '@/components/stage';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { Button, Text, makeStyles } from '@/ui';

/**
 * "/forgot-password": asks the API to email a reset link that opens `/reset-password`. The answer
 * is the same whether or not the address has an account, so this says so too.
 */
export default function ForgotPassword() {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (!REAL_AUTH) return <Redirect href="/welcome" />;

  const submit = () => {
    setSending(true);
    setError(null);
    requestPasswordReset(email.trim(), createURL('/reset-password'))
      .then(
        () => setSent(true),
        (e: Error) => setError(e.message),
      )
      .finally(() => setSending(false));
  };

  return (
    <Screen
      flush
      title="Reset your password"
      bar={<TopBar back="Back" logo onBack={() => router.back()} />}
      footer={
        sent ? (
          <Button label="Back to sign in" onPress={() => router.replace('/sign-in')} />
        ) : (
          <Button
            label={sending ? 'Sending…' : 'Send reset link'}
            disabled={!email.includes('@') || sending}
            onPress={submit}
          />
        )
      }
    >
      <View style={styles.page}>
        <FlowTitle text="Reset your password" accent="password" />
        {sent ? (
          <Col>
            <StatusNote icon="info" tone="ink">
              If an account uses that address, we have sent a link to choose a new password. It
              works for 30 minutes.
            </StatusNote>
          </Col>
        ) : (
          <>
            <Col>
              <Text variant="lead" color="secondary">
                Enter your email and we will send you a link.
              </Text>
            </Col>
            <Col>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoComplete="email"
                keyboardType="email-address"
                autoCapitalize="none"
              />
            </Col>
          </>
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
  page: { gap: spacing.md },
}));
