import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { makeStyles, useScrollLight, useTeamLight } from './theme';
import { useReducedMotion } from './useReducedMotion';

const HEIGHT = 2;
/** The glow is this share of the edge's width. */
const GLOW = 0.45;

/**
 * The lit top edge of chrome and hero surfaces: a hairline with a glow in the team colour (the
 * action red until the app knows the team) that slides as the screen scrolls. It reads one shared value on the UI thread, so
 * scrolling never re-renders React; under reduced motion the glow stays put.
 */
export function LitEdge({ color }: { color?: string }) {
  const styles = useStyles();
  const team = useTeamLight();
  const light = useScrollLight();
  const reduced = useReducedMotion();
  const glow = useAnimatedStyle(() => ({
    left: `${(reduced ? 0.3 : light.value) * (1 - GLOW) * 100}%`,
  }));
  return (
    <View style={styles.edge}>
      <Animated.View style={[styles.glow, { backgroundColor: color ?? team }, glow]} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  edge: {
    pointerEvents: 'none',
    height: HEIGHT,
    backgroundColor: t.litEdge.rest,
    overflow: 'hidden',
  },
  glow: { ...StyleSheet.absoluteFill, right: undefined, width: `${GLOW * 100}%` },
}));
