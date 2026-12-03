import type { ReactNode } from 'react';
import { View } from 'react-native';
import { alpha, spacing } from '@team-impact/ui-tokens';
import { gradient, LitEdge, makeStyles, useStage } from '@/ui';

/** The stage light behind a card (mock-up `stage`), as the Card tab draws it. */
const GLOW = { width: 460, height: 560, lift: 30 };

/**
 * A card on the stage (mock-up `stage(...)`): the team glow behind it and a lit line across the
 * screen under it. The glow is the foundation's team glow, never a colour of its own.
 */
export function CardStage({ children, tight }: { children: ReactNode; tight?: boolean }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={[styles.stage, tight && styles.tight]}>
      <View
        pointerEvents="none"
        style={[
          styles.glow,
          gradient(`radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} 100%)`),
        ]}
      />
      <View style={styles.edge}>
        <LitEdge />
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  stage: {
    alignItems: 'center',
    paddingTop: spacing.lg - spacing.tight,
    paddingBottom: spacing.xl - spacing['2xs'],
  },
  tight: { paddingTop: spacing.tight, paddingBottom: spacing.lg - spacing['2xs'] },
  glow: {
    position: 'absolute',
    top: -GLOW.lift,
    alignSelf: 'center',
    width: GLOW.width,
    height: GLOW.height,
    opacity: 0.9,
  },
  edge: { position: 'absolute', left: 0, right: 0, bottom: spacing.sm },
}));
