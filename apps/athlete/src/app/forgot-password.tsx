import { useState } from 'react';
import { Platform, View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { auth, authMessage } from '@/api/auth';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { StatusNote, TopBar } from '@/components/stage';
import { Button, makeStyles } from '@/ui';

/**
 * Where the API may send the browser back to after a reset link. It must be ours (the API refuses
 * anything else); the emailed link itself always opens the app's `/reset-password`.
 */
const resetLanding = () =>
  Platform.OS === 'web' && typeof window !== 'undefined'
    ? `${window.location.origin}/reset-password`
    : 'teamimpact://reset-password';

/**
 * "/forgot-password": emails a link to choose a new password. The answer is the same whether or
 * not the address has an account, so this screen never says which.
 */
export default function ForgotPassword() {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const submit = async () => {
    if (!email.includes('@')) return;
    setBusy(true);
    setError(null);
    try {
      await auth.requestPasswordReset(email.trim(), resetLanding());
      setSentTo(email.trim());
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      flush
      title="Reset your password"
      bar={<TopBar back="Sign in" logo fallback="/sign-in" />}
      footer={
        sentTo ? undefined : (
          <Button
            label={busy ? 'Sending…' : 'Email me a link'}
            disabled={!email.includes('@') || busy}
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
