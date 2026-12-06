import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { DeckDecision } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { makeStyles, Pill, timing } from '@/ui';

export type Decision = DeckDecision['decision'];

/** A swipe this far (share of the card's width) or this fast decides; anything less springs back. */
const DECIDE_AT = 0.3;
const DECIDE_SPEED = 800;
/** The card leans this many degrees at a full card-width drag. */
const LEAN = 8;
/** It flies this many card-widths off screen. */
const FLING = 1.5;
/** Horizontal movement before the swipe takes over; vertical movement first lets the page scroll. */
const ACTIVATE_X = 12;
const FAIL_Y = 16;

/**
 * One card of a list's deck that can be swiped (open community §6): right saves it to the list,
 * left passes it for that list. The buttons under it do the same through `exiting`, so the swipe is
 * never the only way. Under reduced motion the card doesn't follow the finger or fly off: a swipe
 * still decides, and the card fades out instead. Mount it with a `key` per card so each one starts
 * fresh (and fades in).
 */
export function SwipeCard({
  width,
  reduceMotion,
  exiting,
  disabled,
  onSwipe,
  onExited,
  children,
}: {
  width: number;
  reduceMotion: boolean;
  /** Set once a decision is made (by swipe or button): the card leaves, then `onExited` runs. */
  exiting: Decision | null;
  disabled?: boolean;
  /** A swipe went far enough: the parent decides (and sets `exiting`). */
  onSwipe: (decision: Decision) => void;
  onExited: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const x = useSharedValue(0);
  const opacity = useSharedValue(0);

  // Every card fades in, in both modes.
  useEffect(() => {
    opacity.set(withTiming(1, timing.small));
  }, [opacity]);

  useEffect(() => {
    if (!exiting) return;
    const done = (finished?: boolean) => {
      'worklet';
      if (finished) scheduleOnRN(onExited);
    };
    if (reduceMotion) {
      opacity.set(withTiming(0, timing.small, done));
      return;
    }
    const sign = exiting === 'save' ? 1 : -1;
    opacity.set(withTiming(0, timing.screen));
    x.set(withTiming(sign * width * FLING, timing.screen, done));
  }, [exiting, reduceMotion, width, x, opacity, onExited]);

  const pan = Gesture.Pan()
    .enabled(!disabled && !exiting)
    .activeOffsetX([-ACTIVATE_X, ACTIVATE_X])
    .failOffsetY([-FAIL_Y, FAIL_Y])
    .onUpdate((e) => {
      if (!reduceMotion) x.set(e.translationX);
    })
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > width * DECIDE_AT;
      const fast = Math.abs(e.velocityX) > DECIDE_SPEED;
      if (far || fast) {
        scheduleOnRN(onSwipe, e.translationX > 0 ? 'save' : 'pass');
      } else if (!reduceMotion) {
        x.set(withTiming(0, timing.small));
      }
    });

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: reduceMotion
      ? []
      : [
          { translateX: x.get() },
          { rotate: `${interpolate(x.get(), [-width, width], [-LEAN, LEAN])}deg` },
        ],
  }));
  // While dragging, the side it would land on names itself (opacity only).
  const saveHint = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, width * DECIDE_AT], [0, 1], 'clamp'),
  }));
  const passHint = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-width * DECIDE_AT, 0], [1, 0], 'clamp'),
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.card, cardStyle]}>
        {children}
        {!reduceMotion && (
          <View pointerEvents="none" style={styles.hints}>
            <Animated.View style={passHint}>
              <Pill label="Pass" caps />
            </Animated.View>
            <Animated.View style={saveHint}>
              <Pill label="Save" tone="attention" caps />
            </Animated.View>
          </View>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

const useStyles = makeStyles(() => ({
  card: { alignItems: 'center' },
  hints: {
    position: 'absolute',
    top: spacing.md,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
}));
