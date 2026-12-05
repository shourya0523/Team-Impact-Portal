import { useCallback } from 'react';
import {
  cancelAnimation,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { duration } from '@team-impact/ui-tokens';
import { haptics } from './haptics';
import { ease, timing } from './motion';
import { useReducedMotion } from './useReducedMotion';

/** One breath of the pulse while the image is made and the share sheet is up. */
const BREATH_MS = duration.pulse / 2;
/** How much the card swells on each breath, and on the burst when it's sent. */
const BREATH_SCALE = 0.025;
const BURST_SCALE = 0.05;
/** The halo grows past the card's edge on the burst. */
const HALO_BURST_SCALE = 0.25;
/** The halo's glow at rest while sharing, at the top of a breath, and at the burst. */
const HALO_LOW = 0.35;
const BURST_UP_MS = 140;
const BURST_DOWN_MS = 650;
const FADE = { ...timing.small, reduceMotion: ReduceMotion.Never };

/**
 * The card glowing while you share it: `start()` when sharing begins (a commit buzz, then the card
 * breathes and its halo pulses), `done(sent)` when the share sheet closes (a success buzz and one
 * bright burst if it went out; the glow just fades if not). Put `card` on a wrapper around the
 * card face and `halo` on a glow behind it, never on the face itself, so nothing bakes into the
 * captured image. Reduced motion: no swelling, the halo fades up and down instead of pulsing.
 */
export function useSharePulse() {
  const reduced = useReducedMotion();
  const breath = useSharedValue(0);
  const burst = useSharedValue(0);
  const lit = useSharedValue(0);

  const start = useCallback(() => {
    haptics.commit();
    lit.value = withTiming(1, FADE);
    if (!reduced) {
      breath.value = withRepeat(
        withSequence(
          withTiming(1, { duration: BREATH_MS, easing: ease.standard }),
          withTiming(0, { duration: BREATH_MS, easing: ease.standard }),
        ),
        -1,
      );
    }
  }, [reduced, breath, lit]);

  const done = useCallback(
    (sent: boolean) => {
      cancelAnimation(breath);
      breath.value = withTiming(0, FADE);
      if (sent) {
        haptics.success();
        burst.value = withSequence(
          withTiming(1, {
            duration: BURST_UP_MS,
            easing: ease.standard,
            reduceMotion: ReduceMotion.Never,
          }),
          withTiming(0, {
            duration: BURST_DOWN_MS,
            easing: ease.standard,
            reduceMotion: ReduceMotion.Never,
          }),
        );
      }
      lit.value = withTiming(0, {
        ...FADE,
        duration: sent ? BURST_UP_MS + BURST_DOWN_MS : FADE.duration,
      });
    },
    [breath, burst, lit],
  );

  const card = useAnimatedStyle(() =>
    reduced
      ? { transform: [] }
      : { transform: [{ scale: 1 + BREATH_SCALE * breath.value + BURST_SCALE * burst.value }] },
  );

  const halo = useAnimatedStyle(() => ({
    opacity: Math.min(1, lit.value * (HALO_LOW + (1 - HALO_LOW) * breath.value) + burst.value),
    transform: reduced
      ? []
      : [{ scale: 1 + BREATH_SCALE * breath.value + HALO_BURST_SCALE * burst.value }],
  }));

  return { start, done, card, halo };
}
