import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { StatusNote, TopBar } from '@/components/stage';
import { Col, FlowTitle } from '@/components/start/kit';
import { Screen } from '@/components/ui';
import { Button, makeStyles } from '@/ui';

/**
 * "/verified": where the emailed verification link ends once the API has checked it (opened as
 * `teamimpact://verified` on a phone). A bad or expired link arrives as `?error=…`; signing in
 * sends a fresh one.
 */
export default function Verified() {
  const styles = useStyles();
  const { error } = useLocalSearchParams<{ error?: string }>();
  const failed = Boolean(error);
  return (
    <Screen
      flush
      title="Email verification"
      bar={<TopBar logo />}
      footer={<Button label="Go to sign in" onPress={() => router.replace('/sign-in')} />}
    >
      <View style={styles.page}>
        <FlowTitle
          text={failed ? 'We could not verify that link' : 'Email verified'}
          accent={failed ? 'could not' : 'verified'}
        />
        <Col>
          <StatusNote icon="info" tone="ink">
            {failed
              ? 'It may have expired. Sign in and we will send you a fresh one.'
              : 'You can sign in now.'}
          </StatusNote>
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md },
}));
