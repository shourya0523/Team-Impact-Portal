import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { signInWithPassword } from '@/api/auth';
import { TopBar } from '@/components/stage';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { safeNext } from '@/navigation/next';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { Button, Text, makeStyles } from '@/ui';

/**
 * "/sign-in": email and password (Better Auth, docs/auth.md). `?next=` returns to where they came
 * from (a scanned team code, a coach invite). Unverified accounts are told a fresh link was sent;
 * suspended ones are refused; a wrong password and an unknown address read the same (the API's
 * codes, worded in `api/auth.ts`). On the mock API (`flags.devSignIn`) the role picker
 * (`/dev-sign-in`) takes its place.
 */
export default function SignIn() {
  const styles = useStyles();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const { devSignIn, setMe, setRole } = useRole();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (devSignIn) return <Redirect href="/dev-sign-in" />;

  const ready = email.includes('@') && password.length > 0;

  const submit = () => {
    if (!ready) return;
    setSending(true);
    setError(null);
    signInWithPassword(email.trim(), password).then(
      (me) => {
        setMe(me);
        setRole(me.role);
        // Athletes, parents and teens with no team yet pick one first, as after a fresh sign-up,
        // unless they came here from a team code or an invite.
        const needsTeam = me.role === 'athlete' || me.role === 'parent' || me.role === 'teen';
        router.replace(
          safeNext(next) ??
            (needsTeam && me.teamIds.length === 0 ? '/onboarding/find-team' : firstTab(me.role)),
        );
      },
      (e: Error) => {
        setPassword('');
        setError(e.message);
        setSending(false);
      },
    );
  };

  return (
    <Screen
      flush
      title="Sign in"
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={
        <>
          <Button
            label={sending ? 'Signing in…' : 'Sign in'}
            disabled={!ready || sending}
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
