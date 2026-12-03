import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '@team-impact/ui-tokens';
import { Badge, BrandRow, Col, FlowTitle } from '@/components/start/kit';
import { Button, Text, makeStyles } from '@/ui';
import { Screen } from '@/components/ui';

const BADGE = 112;

/**
 * "/onboarding/under-13": children never get an account (PRD §2). A parent or guardian signs up,
 * then adds the child to their team's join request; the child's profile is run by the parent.
 * Mock-up HfUnder13: the navy ground, the red badge and two ways on.
 */
export default function Under13() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Screen
      flush
      title="A grown-up sets this up"
      ground="navy"
      footer={
        <>
          <Button label="I’m a parent: sign up" onPress={() => router.replace('/sign-up')} />
          <Button
            label="Back to welcome"
            variant="secondary"
            onPress={() => router.replace('/welcome')}
          />
        </>
      }
    >
      <View style={[styles.brand, { paddingTop: insets.top + spacing.lg }]}>
        <BrandRow />
      </View>
      <View style={styles.badge}>
        <Badge icon="child" size={BADGE} />
      </View>
      <View style={styles.copy}>
        <FlowTitle text="A grown-up sets this up" accent="grown-up" ground="navy" />
        <Col>
          <Text variant="lead">
            You need to be 13 or older for your own account. Ask your parent or guardian to sign up.
            They can add you to your team, and you’ll be on it as soon as the coach says yes.
          </Text>
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  brand: { paddingHorizontal: spacing.md },
  badge: { paddingHorizontal: spacing.md, paddingTop: spacing['3xl'] + spacing.tight },
  copy: { gap: spacing.sm, paddingTop: spacing.lg + spacing.xs },
}));
