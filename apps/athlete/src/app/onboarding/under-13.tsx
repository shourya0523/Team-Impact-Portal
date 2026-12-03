import { router } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '@team-impact/ui-tokens';
import { Button, Icon, Text, makeStyles } from '@/ui';

const BADGE = 64;

/**
 * "/onboarding/under-13": children never get an account (PRD §2). A parent or guardian signs up,
 * then adds the child to their team's join request; the child's profile is run by the parent.
 */
export default function Under13() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg },
      ]}
    >
      <View style={styles.hero}>
        <View style={styles.badge}>
          <Icon name="child" size={30} color={colors.white} />
        </View>
        <Text variant="display" size="xl" color="ink">
          A grown-up{'\n'}sets this up
        </Text>
        <Text color="secondary">
          You need to be 13 or older for your own account. Ask your parent or guardian to sign up.
          They can add you to your team, and you’ll be on it as soon as the coach says yes.
        </Text>
      </View>
      <View style={styles.actions}>
        <Button
          label="I’m a parent: sign up"
          variant="secondary"
          size="lg"
          onPress={() => router.replace('/sign-up')}
        />
        <Button
          label="Back to welcome"
          variant="ghost"
          size="lg"
          onPress={() => router.replace('/welcome')}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.ground, paddingHorizontal: spacing.lg },
  hero: { flex: 1, justifyContent: 'center', gap: spacing.md },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { gap: spacing.sm },
}));
