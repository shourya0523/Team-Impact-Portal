import { useEffect, type ReactNode } from 'react';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { rise, riseDelay } from '@team-impact/ui-tokens';
import { timing } from './motion';
import { useReducedMotion } from './useReducedMotion';

/**
 * Staggered rise on mount: `index` picks the delay, capped so a long list never waits. Under
 * reduced motion the movement is dropped and only the fade stays.
 */
export function FadeSlideIn({
  children,
  index = 0,
  delay = 0,
}: {
  children: ReactNode;
  index?: number;
  /** Extra wait in ms, for content that follows another animation. */
  delay?: number;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(delay + riseDelay(index), withTiming(1, timing.screen));
  }, [delay, index, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduced ? 0 : (1 - progress.value) * rise.distance }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
