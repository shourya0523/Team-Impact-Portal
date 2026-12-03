import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { alpha } from '@team-impact/ui-tokens';
import { gradient, LIGHT_REST, useScrollLight, useStage } from './theme';
import { useReducedMotion } from './useReducedMotion';

/** The stadium light: an ellipse this wide and tall, centred just above the top edge. */
const TOP = { rx: 620, ry: 380, above: 0.12 };
/** The accent light: smaller, centred just below the bottom edge on the opposite side. */
const LOW = { rx: 460, ry: 320, below: 0.1 };
/** Both lights fade out by this share of their radius. */
const FADE = '72%';

/**
 * The lit ground behind every screen (mock-up `screen()`): a wide, soft light in the team's colour
 * across the top that drifts sideways as the screen scrolls, and a faint accent light low on the
 * opposite side. Two static gradients moved with `translateX` from one shared value: no blur, no
 * re-render, transform only. Glass and lit borders on top pick the light up. Under reduced motion
 * the lights stay where they rest.
 */
export function StageLight() {
  const { width, height } = useWindowDimensions();
  const stage = useStage();
  const light = useScrollLight();
  const reduced = useReducedMotion();
  const top = useAnimatedStyle(() => ({
    transform: [{ translateX: ((reduced ? LIGHT_REST : light.value) - 0.5) * width }],
  }));
  const low = useAnimatedStyle(() => ({
    transform: [{ translateX: (0.5 - (reduced ? LIGHT_REST : light.value)) * width }],
  }));
  return (
    <View pointerEvents="none" style={styles.fill}>
      <Animated.View
        style={[
          styles.light,
          {
            width: TOP.rx * 2,
            height: TOP.ry * 2,
            left: width / 2 - TOP.rx,
            top: -height * TOP.above - TOP.ry,
          },
          gradient(
            `radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} ${FADE})`,
          ),
          top,
        ]}
      />
      <Animated.View
        style={[
          styles.light,
          {
            width: LOW.rx * 2,
            height: LOW.ry * 2,
            left: width / 2 - LOW.rx,
            top: height * (1 + LOW.below) - LOW.ry,
          },
          gradient(
            `radial-gradient(closest-side, ${stage.accentGlow} 0%, ${alpha(stage.accentGlow, 0)} ${FADE})`,
          ),
          low,
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  light: { position: 'absolute' },
});
