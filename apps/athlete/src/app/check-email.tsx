import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { Col, FlowTitle } from '@/components/start/kit';
import { Screen } from '@/components/ui';
import { StatusNote, TopBar } from '@/components/stage';
import { Button, Text, makeStyles } from '@/ui';

/**
 * "/check-email": after signing up on the real API. Nobody is signed in until the emailed link is
 * opened. The wording is the same whether or not the address already had an account (that owner
 * gets an email instead), so nothing here reveals who has one. `?next=` carries a scanned team
 * code through to sign-in.
 */
export default function CheckEmail() {
  const styles = useStyles();
  const { email, next } = useLocalSearchParams<{ email?: string; next?: string }>();
  return (
    <Screen
      flush
      title="Check your inbox"
      bar={<TopBar back="Back" logo fallback="/welcome" />}
      footer={
        <Button
          label="I’ve verified, sign in"
          onPress={() => router.replace({ pathname: '/sign-in', params: next ? { next } : {} })}
        />
      }
    >
      <View style={styles.page}>
        <FlowTitle text="Check your inbox" accent="inbox" />
        <Col gap="md">
          <StatusNote icon="info" tone="ink">
            We’ve sent a link to {email ?? 'your email'}. Open it to verify your address, then sign
            in. It works for 24 hours.
          </StatusNote>
          <Text variant="small" weight="medium" color="muted">
            Nothing there? Check spam, or sign in: we’ll send a fresh link.
          </Text>
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
}));
