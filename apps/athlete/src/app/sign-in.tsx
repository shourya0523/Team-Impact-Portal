import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { signInWithPassword } from '@/api/auth';
import { REAL_AUTH } from '@/api/config';
import { TopBar } from '@/components/stage';
import { Field } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { Button, makeStyles } from '@/ui';

/**
 * "/sign-in": email and password (`EXPO_PUBLIC_AUTH=real`). The mock build signs in through
 * `/dev-sign-in` instead. Unverified accounts are told a fresh link was sent; suspended ones are
 * refused (the API's codes, worded in `api/auth.ts`).
 */
export default function SignIn() {
  const styles = useStyles();
  const { setMe, setRole } = useRole();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (!REAL_AUTH) return <Redirect href="/welcome" />;

  const ready = email.includes('@') && password.length > 0;

  const submit = () => {
    setSending(true);
    setError(null);
    signInWithPassword(email.trim(), password).then(
      (me) => {
        setMe(me);
        setRole(me.role);
        // Athletes, parents and teens with no team yet pick one first, as after a fresh sign-up.
        const needsTeam = me.role === 'athlete' || me.role === 'parent' || me.role === 'teen';
        router.replace(
          needsTeam && me.teamIds.length === 0 ? '/onboarding/find-team' : firstTab(me.role),
        );
      },
      (e: Error) => {
        setError(e.message);
        setSending(false);
      },
    );
  };

  return (
    <Screen
      flush
      title="Sign in"
      bar={<TopBar back="Back" logo onBack={() => router.back()} />}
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
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            autoComplete="current-password"
            secureTextEntry
            onSubmitEditing={() => ready && submit()}
          />
        </Col>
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
