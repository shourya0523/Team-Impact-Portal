import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { StatusNote, TopBar } from '@/components/stage';
import { Button, makeStyles } from '@/ui';

/**
 * "/verified": where the emailed verification link lands once the API has checked it
 * (`?error=…` when it was bad or expired). Signing in with an unverified address sends a fresh
 * link, so signing in is the way on either way.
 */
export default function Verified() {
  const styles = useStyles();
  const { error } = useLocalSearchParams<{ error?: string }>();
  return (
    <Screen
      flush
      title={error ? 'Link expired' : 'Email verified'}
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={<Button label="Sign in" onPress={() => router.replace('/sign-in')} />}
    >
      <View style={styles.page}>
        <FlowTitle
          text={error ? 'That link didn’t work' : 'You’re verified'}
          accent={error ? 'didn’t work' : 'verified'}
        />
        <Col>
          {error ? (
            <ErrorText>
              Verification links work for 24 hours. Sign in and we’ll send you a fresh one.
            </ErrorText>
          ) : (
            <StatusNote icon="info" tone="ink">
              Your email is verified. Sign in with the password you chose.
            </StatusNote>
          )}
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
}));
