import { View } from 'react-native';
import { layout, spacing } from '@team-impact/ui-tokens';

import { monogram } from '@/theme';
import { LitEdge, makeStyles, RingAvatar, Text, useStage } from '@/ui';

const HEIGHT = 190;

/**
 * The team you're asking to join (mock-up `teambanner`): a full-width glass band with the team's
 * monogram huge and faint behind it, the solid crest, the eyebrow and the name in the display
 * face, and the lit edge along the bottom (lit in the team's colour once the screen hands it over).
 */
export function TeamBanner({
  eyebrow,
  name,
  sub,
  logoUrl,
}: {
  eyebrow: string;
  name: string;
  sub?: string;
  /** The team's logo; without one the crest shows the monogram. */
  logoUrl?: string | null;
}) {
  const styles = useStyles();
  const stage = useStage();
  const mono = monogram(name);
  return (
    <View style={styles.banner}>
      <Text variant="decor" size="xl" style={styles.decor}>
        {mono}
      </Text>
      <View style={styles.row}>
        <RingAvatar
          decorative
          name={name}
          initials={mono}
          uri={logoUrl}
          size={layout.avatar.lg - spacing.sm}
          solid
        />
        <View style={styles.grow}>
          <Text variant="eyebrow" style={{ color: stage.accent }}>
            {eyebrow}
          </Text>
          <Text variant="display" size="xl" numberOfLines={2}>
            {name}
          </Text>
          {sub && (
            <Text variant="label" weight="medium" color="muted">
              {sub}
            </Text>
          )}
        </View>
      </View>
      <View style={styles.edge}>
        <LitEdge height={3} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  banner: {
    height: HEIGHT,
    justifyContent: 'flex-end',
    backgroundColor: t.stage.panel,
    overflow: 'hidden',
  },
  decor: {
    position: 'absolute',
    right: -spacing.snug,
    top: -spacing.lg,
    color: t.hairline,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.snug + spacing['2xs'],
    padding: spacing.md,
  },
  grow: { flex: 1, gap: spacing.xs },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
}));
