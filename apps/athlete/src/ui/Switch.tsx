import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { colors } from '@team-impact/ui-tokens';
import { haptics } from './haptics';
import { timing } from './motion';
import { makeStyles } from './theme';
import { useReducedMotion } from './useReducedMotion';

const WIDTH = 52;
const HEIGHT = 32;
const KNOB = 26;
const PAD = (HEIGHT - KNOB) / 2;
const TRAVEL = WIDTH - KNOB - PAD * 2;

/**
 * The one switch: a track and a knob, drawn only. The row or control around it is the pressable
 * (`accessibilityRole="switch"`), so there is one touch target. On is the action red; the knob
 * slides (transform only), or jumps under reduced motion.
 */
export function Switch({ on }: { on: boolean }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const x = useSharedValue(on ? TRAVEL : 0);
  const was = useRef(on);
  useEffect(() => {
    // A tick when the switch actually flips, never when it first appears.
    if (was.current !== on) haptics.select();
    was.current = on;
    x.value = reduced ? (on ? TRAVEL : 0) : withTiming(on ? TRAVEL : 0, timing.small);
  }, [on, reduced, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <View style={[styles.track, on && styles.on]}>
      <Animated.View style={[styles.knob, on && styles.knobOn, knob]} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  track: {
    width: WIDTH,
    height: HEIGHT,
    borderRadius: HEIGHT / 2,
    padding: PAD,
    backgroundColor: t.field.border,
  },
  on: { backgroundColor: colors.action },
  // Off: a ground-coloured knob on the grey track; on: white on the action red (both 3:1 or more).
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: t.ground },
  knobOn: { backgroundColor: colors.white },
}));
