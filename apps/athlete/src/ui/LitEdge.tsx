import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { gradient, LIGHT_REST, makeStyles, useScrollLight, useStage, useTheme } from './theme';
import { useReducedMotion } from './useReducedMotion';

/** Half the hot spot's width: accent in the middle, team light either side, then the rest colour. */
const SPAN = 220;

/**
 * A lit line (mock-up `LIT`): a hairline in the rest colour with a hot spot (accent at its centre,
 * the team light either side) that slides with the stage light as the screen scrolls. The hot spot
 * is one static gradient moved with `translateX` from the shared light value: no re-render. Under
 * reduced motion it stays where the light rests.
 */
export function LitEdge({ height = 2, color }: { height?: number; color?: string }) {
  const styles = useStyles();
  const stage = useStage();
  const rest = useTheme().stage.litRest;
  const light = useScrollLight();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const team = color ?? stage.light;
  const spot = useAnimatedStyle(() => ({
    transform: [{ translateX: (reduced ? LIGHT_REST : light.value) * width - SPAN }],
  }));
  return (
    <View style={[styles.edge, { height }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <Animated.View
          style={[
            styles.spot,
            gradient(
              `linear-gradient(90deg, ${rest} 0%, ${team} 27%, ${stage.accent} 50%, ${team} 73%, ${rest} 100%)`,
            ),
            spot,
          ]}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  edge: {
    pointerEvents: 'none',
    backgroundColor: t.stage.litRest,
    overflow: 'hidden',
  },
  spot: { ...StyleSheet.absoluteFill, right: undefined, width: SPAN * 2 },
}));
