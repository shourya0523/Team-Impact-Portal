import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import {
  cancelAnimation,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { haptics } from './haptics';
import { ease, timing } from './motion';
import { useReducedMotion } from './useReducedMotion';

/** The whole reveal: the card rises from below the fold, spinning once, and settles. */
const REVEAL_MS = 1100;
/** How far below its resting place the card starts. */
const RISE = 260;
/** The card starts this small and grows to full size as it comes forward. */
const START_SCALE = 0.72;
/** Depth for the spin, so the card turns in space instead of squashing flat. */
const PERSPECTIVE = 1200;
/**
 * `cardDeal` is a hard ease-out, so the turn is front-loaded: the card is edge-on at about these
 * moments, and has visibly landed well before the timing ends. Ticks follow the edges; the splash
 * follows the landing.
 */
const EDGE_TICKS_MS = [70, 330];
const LAND_MS = 640;
/**
 * Grow and glow when the card lands: it swells (with the spring curve's overshoot) while its aura
 * blooms and the stage glow flares, then everything eases back to rest.
 */
const FLARE_UP_MS = 240;
const FLARE_DOWN_MS = 900;
const FLARE_GLOW_SCALE = 0.22;
const GROW = 0.07;
/** The aura hugging the card's edges: soft at rest, full at the bloom. */
const AURA_REST = 0.35;
const AURA_BLOOM_SCALE = 0.08;
/** The glow rests at this opacity, as the stage drew it before. */
const GLOW_REST = 0.9;
/** Fades are the reduced-motion fallback, so they run even when the system asks for less motion. */
const FADE = { ...timing.screen, reduceMotion: ReduceMotion.Never };

/**
 * "Pull up your card": every time the Card tab comes into focus, the Impact Card rises into the
 * screen spinning once, its team glow climbing with it, then lands with a flare of light and a
 * splash you can feel, growing and glowing as it lands. Spread `card` on the card's wrapper,
 * `glow` on the stage glow behind it and `aura` on a card-sized glow just behind the card; pass
 * `ready` once the card is on screen. Reduced motion: card and glow just fade in; the haptics
 * still play, since they aren't motion.
 */
export function useCardReveal(ready: boolean) {
  const reduced = useReducedMotion();
  // Starts hidden: the first frame on focus must never show the card already in place.
  const p = useSharedValue(0);
  const flare = useSharedValue(0);

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      const timers: (() => void)[] = [];
      p.value = 0;
      flare.value = 0;
      if (reduced) {
        p.value = withTiming(1, FADE);
      } else {
        p.value = withTiming(1, { duration: REVEAL_MS, easing: ease.cardDeal });
        flare.value = withSequence(
          withTiming(0, { duration: LAND_MS }),
          withTiming(1, { duration: FLARE_UP_MS, easing: ease.spring }),
          withTiming(0, { duration: FLARE_DOWN_MS, easing: ease.standard }),
        );
        for (const ms of EDGE_TICKS_MS) {
          const id = setTimeout(haptics.select, ms);
          timers.push(() => clearTimeout(id));
        }
      }
      const land = setTimeout(() => timers.push(haptics.splash()), reduced ? 0 : LAND_MS);
      timers.push(() => clearTimeout(land));
      // Leaving the tab: cancel any buzz still to come and go back to hidden, ready to rise again.
      return () => {
        timers.forEach((cancel) => cancel());
        cancelAnimation(p);
        cancelAnimation(flare);
        p.value = 0;
        flare.value = 0;
      };
    }, [ready, reduced, p, flare]),
  );

  const card = useAnimatedStyle(() => {
    const opacity = interpolate(p.value, [0, 0.15], [0, 1], Extrapolation.CLAMP);
    if (reduced) return { opacity, transform: [] };
    return {
      opacity,
      transform: [
        { perspective: PERSPECTIVE },
        { translateY: interpolate(p.value, [0, 1], [RISE, 0]) },
        { rotateY: `${interpolate(p.value, [0, 1], [360, 0])}deg` },
        {
          scale: interpolate(p.value, [0, 1], [START_SCALE, 1]) * (1 + GROW * flare.value),
        },
      ],
    };
  });

  const glow = useAnimatedStyle(() => {
    const opacity = interpolate(p.value, [0, 0.5], [0, GLOW_REST], Extrapolation.CLAMP);
    if (reduced) return { opacity, transform: [] };
    return {
      opacity: Math.min(1, opacity + (1 - GLOW_REST) * flare.value),
      transform: [
        { translateY: interpolate(p.value, [0, 1], [RISE, 0]) },
        { scale: interpolate(p.value, [0, 1], [0.6, 1]) * (1 + FLARE_GLOW_SCALE * flare.value) },
      ],
    };
  });

  // Rests soft once the card has arrived, blooms to full on landing; reduced motion just fades.
  const aura = useAnimatedStyle(() => {
    const rest = AURA_REST * interpolate(p.value, [0.5, 1], [0, 1], Extrapolation.CLAMP);
    const opacity = rest + (1 - AURA_REST) * flare.value;
    if (reduced) return { opacity, transform: [] };
    return { opacity, transform: [{ scale: 1 + AURA_BLOOM_SCALE * flare.value }] };
  });

  return { card, glow, aura };
}
