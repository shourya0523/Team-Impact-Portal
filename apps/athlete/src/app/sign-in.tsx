import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { auth, authMessage } from '@/api/auth';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { TopBar } from '@/components/stage';
import { useRole } from '@/navigation/role';
import { safeNext } from '@/navigation/next';
import { firstTab } from '@/navigation/tabs';
import { Button, Text, makeStyles } from '@/ui';

/**
 * "/sign-in": email and password (Better Auth, docs/auth.md). `?next=` returns to where they came
 * from (a scanned team code, a coach invite). An unverified address is refused and sent a fresh
 * link; a wrong password and an unknown address read the same. On the mock API the role picker
 * (`/dev-sign-in`) takes its place.
 */
export default function SignIn() {
  const styles = useStyles();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { devSignIn, setMe, setRole } = useRole();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (devSignIn) return <Redirect href="/dev-sign-in" />;

  const submit = async () => {
    if (!email.includes('@') || !password) return;
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(email.trim(), password);
      const me = await api.me();
      setMe(me);
      setRole(me.role);
      router.replace(safeNext(next) ?? firstTab(me.role));
    } catch (e) {
      setPassword('');
      setError(authMessage(e));
      setBusy(false);
    }
  };

  return (
    <Screen
      flush
      title="Sign in"
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={
        <>
          <Button
            label={busy ? 'Signing in…' : 'Sign in'}
            disabled={!email.includes('@') || !password || busy}
            onPress={submit}
          />
          <Button
            label="Forgot your password?"
            variant="ghost"
            size="sm"
            onPress={() => router.push('/forgot-password')}
          />
        </>
      }
    >
      <View style={styles.page}>
        <FlowTitle text="Welcome back" accent="back" />
        <Col gap="md">
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
            textContentType="username"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            autoComplete="current-password"
            textContentType="password"
            secureTextEntry
            onSubmitEditing={submit}
          />
        </Col>
        {error && (
          <Col>
            <ErrorText>{error}</ErrorText>
          </Col>
        )}
        <Col>
          <Text variant="small" weight="medium" color="muted">
            New here? Go back and create an account. Under 13? A parent or guardian signs up and
            adds you to the team.
          </Text>
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
}));
