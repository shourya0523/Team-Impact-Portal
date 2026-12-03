import { router } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { FlowTitle, StepHead } from '@/components/start/kit';
import { Button, Text, makeStyles, useStage } from '@/ui';
import { TopBar } from '@/components/stage';
import { Screen } from '@/components/ui';

/** The five house rules (mock-up HfHouseRules), in the order they're shown. */
const RULES: { title: string; body: string }[] = [
  { title: 'Look out for each other', body: 'Be the teammate you would want. No bullying, ever.' },
  { title: 'Kids are on these teams', body: 'Keep everything OK for a nine-year-old to read.' },
  { title: 'No health details', body: 'Not yours, not anyone else’s. We never ask for them.' },
  { title: 'Posts are checked', body: 'Every post is screened before others see it.' },
  { title: 'See something off? Flag it', body: 'Reports are private. You can block anyone.' },
];

const NUMBER = 40;

/**
 * "/onboarding/terms": the house rules before finding a team. Agreeing goes on to the team search.
 * Teens confirmed a parent or guardian agreed when they signed up, so the rules are the same here.
 */
export default function HouseRules() {
  const styles = useStyles();
  const stage = useStage();
  return (
    <Screen
      flush
      title="House rules"
      bar={<TopBar back="Back" logo />}
      footer={<Button label="I agree" onPress={() => router.push('/onboarding/find-team')} />}
    >
      <View style={styles.page}>
        <StepHead label="Before you join" step={2} total={3} />
        <FlowTitle text="House rules" accent="rules" />
        <View accessibilityRole="list">
          {RULES.map((r, i) => (
            <View key={r.title} style={[styles.rule, i > 0 && styles.line]}>
              <View style={styles.number}>
                <Text variant="numeral" size="ticket" style={{ color: stage.accent }} aria-hidden>
                  {i + 1}
                </Text>
              </View>
              <View style={styles.grow}>
                <Text variant="lead" weight="semibold">
                  {r.title}
                </Text>
                <Text weight="medium" color="muted">
                  {r.body}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  page: { gap: spacing.md },
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.snug,
    paddingHorizontal: spacing.md,
  },
  line: { borderTopWidth: 1, borderTopColor: t.hairline },
  number: { width: NUMBER, alignItems: 'center' },
  grow: { flex: 1 },
}));
