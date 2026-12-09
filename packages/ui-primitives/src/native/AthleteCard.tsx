import { useEffect, useId, useMemo, type ComponentRef, type Ref } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, type GestureTouchEvent } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  type DerivedValue,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Platform } from 'react-native';
import { scheduleOnRN } from 'react-native-worklets';
import {
  degreesPerPixel,
  edgeAmount,
  isBackAt,
  isFrontVisible,
  settleAngle,
} from '../athlete-card/flip';
import { describeCard, prepareCard, useFlipState } from '../athlete-card/model';
import type { CardPalette } from '../athlete-card/palette';
import { svgSafeId } from '../athlete-card/patterns';
import {
  CARD_WIDTH,
  cardColors as c,
  cardHeightFor,
  cardMotion,
  cardShine,
  gradientLine,
  holoStops,
  impact,
} from '../athlete-card/spec';
import {
  dealStart,
  followRest,
  mix,
  tiltFromAttitude,
  tiltFromPoint,
  type Attitude,
} from '../athlete-card/tilt';
import type { AthleteCardData } from '../athlete-card/types';
import { BackFace, Foil, FrontFace, Holo } from './ImpactFaces';

/** Drop shadow under the card (mock-up: `drop-shadow(0 24px 40px rgba(0,0,0,0.6))`). */
const cardShadow = `0px 24px 40px ${impact.colors.shadeInner}`;

export type CardSide = 'front' | 'back';

export interface AthleteCardProps {
  athlete: AthleteCardData;
  /** Card width in points; height follows CARD_HEIGHT / CARD_WIDTH. */
  width?: number;
  /** Controlled flip state. Omit to let the card manage it. */
  flipped?: boolean;
  defaultFlipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  /** No longer used: the approved card takes its colours from the team, not the photo. */
  palette?: CardPalette;
  /** Tilt (up to `tilt.maxDegrees`) and holo shine under the finger. Off by default (Signing Day v2: no tilt); never on under Reduce Motion. */
  tilt?: boolean;
  /**
   * Tilt with the phone's own movement (rotation sensor). Default on; off under Reduce Motion or
   * with `tilt` off. A finger on the card adds to it.
   */
  gyro?: boolean;
  /** Deal the card in on mount (card-reveal motion; a fade under Reduce Motion). Default on. */
  dealIn?: boolean;
  /**
   * The OS Reduce Motion setting, live: pass the app's `useReducedMotion()` (apps/athlete
   * `src/ui`), which follows the setting while the app runs. Reanimated's own hook reads it once at
   * start-up, so a change made in Settings would be missed until a restart. Required, so no screen
   * can forget it. True means no tilt, gyro or shine; the deal is a fade and flips are instant.
   */
  reduceMotion: boolean;
  style?: StyleProp<ViewStyle>;
}

export interface AthleteCardFaceProps {
  athlete: AthleteCardData;
  side?: CardSide;
  width?: number;
  /** No longer used: the approved card takes its colours from the team, not the photo. */
  palette?: CardPalette;
  style?: StyleProp<ViewStyle>;
  /** The flat face's host view, e.g. for `captureRef` from react-native-view-shot. */
  ref?: Ref<ComponentRef<typeof View>>;
}

const flipEasing = Easing.bezier(...cardMotion.easing);
const dealEasing = Easing.bezier(...cardMotion.dealEasing);
const flipSpring = { damping: 18, stiffness: 160, mass: 1 };
const tiltSpring = { ...cardMotion.spring };
const followTiming = { duration: cardMotion.followDuration };
const shineTiming = { duration: cardMotion.shineFade };

/** Shared by the interactive card and the flat face: display data and styles. */
const useCardModel = (athlete: AthleteCardData, width: number) => {
  const card = useMemo(() => prepareCard(athlete), [athlete]);
  const styles = useMemo(() => createStyles(width / CARD_WIDTH), [width]);
  return { card, styles };
};

/** A CSS gradient as a view background: `backgroundImage` on web, React Native's own on native. */
const gradient = (css: string): ViewStyle =>
  Platform.OS === 'web'
    ? ({ backgroundImage: css } as ViewStyle)
    : { experimental_backgroundImage: css };

/**
 * The Impact Card, a trading-card-style athlete card: the rookie front (photo, number, name, team, class/major/division)
 * and experience plus personal info on the back. Swipe sideways to turn it (it follows the finger
 * and settles on release), or tap to flip. It deals in on mount and, while touched, tilts toward
 * the finger with a holo shine, springing back to flat on release. Gesture and animation run on
 * the UI thread; React only hears about settled flips.
 */
export const AthleteCard = ({
  athlete,
  width = CARD_WIDTH,
  flipped,
  defaultFlipped,
  onFlippedChange,
  tilt = false,
  gyro = true,
  dealIn = true,
  reduceMotion,
  style,
}: AthleteCardProps) => {
  const { card, styles } = useCardModel(athlete, width);
  const height = cardHeightFor(width);
  const live = !reduceMotion;
  const [isFlipped, setFlipped] = useFlipState(flipped, defaultFlipped, onFlippedChange);
  const tiltOn = tilt && !reduceMotion;

  const angle = useSharedValue(isFlipped ? 180 : 0);
  const restAngle = useSharedValue(isFlipped ? 180 : 0);
  const dragStart = useSharedValue(0);
  const pressed = useSharedValue(1);
  const deal = useSharedValue(dealIn ? 0 : 1);
  const tiltX = useSharedValue(0);
  const tiltY = useSharedValue(0);
  const shineX = useSharedValue(0.5);
  const shineY = useSharedValue(0.5);
  const shineOpacity = useSharedValue(0);
  const turning = useSharedValue(false);
  const gyroPose: GyroValues = {
    x: useSharedValue(0),
    y: useSharedValue(0),
    shineX: useSharedValue(0.5),
    shineY: useSharedValue(0.5),
    strength: useSharedValue(0),
  };

  // Card reveal on mount; under Reduce Motion `dealFrom` only fades.
  const dealFrom = useMemo(() => dealStart(cardMotion.deal, reduceMotion), [reduceMotion]);
  useEffect(() => {
    if (deal.get() === 1) return;
    deal.set(withTiming(1, { duration: cardMotion.dealDuration, easing: dealEasing }));
  }, [deal]);

  // Reduce Motion switched on while the card is shown (the prop is live): drop straight back to
  // flat, with no shine.
  useEffect(() => {
    if (tiltOn) return;
    tiltX.set(0);
    tiltY.set(0);
    shineOpacity.set(0);
    gyroPose.x.set(0);
    gyroPose.y.set(0);
    gyroPose.strength.set(0);
  }, [tiltOn, tiltX, tiltY, shineOpacity, gyroPose.x, gyroPose.y, gyroPose.strength]);

  // Taps, buttons and controlled props land here; swipes have already moved restAngle.
  useEffect(() => {
    if (isBackAt(restAngle.get()) === isFlipped) return;
    const next = restAngle.get() + 180;
    restAngle.set(next);
    angle.set(
      withTiming(next, {
        duration: reduceMotion ? 0 : cardMotion.flipDuration,
        easing: flipEasing,
      }),
    );
  }, [isFlipped, reduceMotion, angle, restAngle]);

  const gesture = useMemo(() => {
    const perPixel = degreesPerPixel(width);
    const pressMs = reduceMotion ? 0 : cardMotion.pressDuration;
    const maxTilt = cardMotion.tiltMax;
    const peak = cardShine.opacity;
    const follow = (event: GestureTouchEvent) => {
      'worklet';
      const touch = event.allTouches[0];
      if (!tiltOn || turning.get() || !touch) return;
      const pose = tiltFromPoint(touch.x, touch.y, width, height, maxTilt);
      tiltX.set(withTiming(pose.rotateX, followTiming));
      tiltY.set(withTiming(pose.rotateY, followTiming));
      shineX.set(pose.shineX);
      shineY.set(pose.shineY);
      shineOpacity.set(withTiming(peak, shineTiming));
    };
    const release = () => {
      'worklet';
      tiltX.set(withSpring(0, tiltSpring));
      tiltY.set(withSpring(0, tiltSpring));
      shineOpacity.set(withTiming(0, shineTiming));
    };
    const pan = Gesture.Pan()
      .activeOffsetX([-10, 10])
      .failOffsetY([-14, 14])
      // Touch events arrive before the pan activates, so the tilt follows a resting finger too.
      .onTouchesDown(follow)
      .onTouchesMove(follow)
      .onStart(() => {
        // A swipe turns the card instead: let go of the tilt.
        turning.set(true);
        release();
        cancelAnimation(angle);
        dragStart.set(angle.get());
      })
      .onUpdate((event) => {
        angle.set(dragStart.get() + event.translationX * perPixel);
      })
      .onEnd((event) => {
        const velocity = event.velocityX * perPixel;
        const target = settleAngle(angle.get(), velocity, restAngle.get());
        angle.set(reduceMotion ? target : withSpring(target, { ...flipSpring, velocity }));
        if (target !== restAngle.get()) {
          restAngle.set(target);
          scheduleOnRN(setFlipped, isBackAt(target));
        }
      })
      .onFinalize(() => {
        turning.set(false);
        release();
      });
    const tap = Gesture.Tap()
      .onBegin(() => {
        pressed.set(withTiming(cardMotion.pressScale, { duration: pressMs }));
      })
      .onFinalize(() => {
        pressed.set(withTiming(1, { duration: pressMs }));
      })
      .onEnd(() => {
        scheduleOnRN(setFlipped, !isBackAt(restAngle.get()));
      });
    return Gesture.Race(pan, tap);
  }, [
    width,
    height,
    reduceMotion,
    tiltOn,
    angle,
    restAngle,
    dragStart,
    pressed,
    turning,
    tiltX,
    tiltY,
    shineX,
    shineY,
    shineOpacity,
    setFlipped,
  ]);

  const cardStyle = useAnimatedStyle(() => {
    const d = deal.get();
    const lift = 1 + (cardMotion.lift - 1) * edgeAmount(angle.get());
    return {
      opacity: mix(dealFrom.opacity, 1, d),
      transform: [
        { perspective: cardMotion.perspective },
        { translateY: mix(dealFrom.translateY, 0, d) * (width / CARD_WIDTH) },
        { rotateZ: `${mix(dealFrom.rotate, 0, d)}deg` },
        // Finger and phone movement add up, never past the maximum tilt.
        { rotateX: `${clampTilt(tiltX.get() + gyroPose.x.get())}deg` },
        { rotateY: `${clampTilt(tiltY.get() + gyroPose.y.get())}deg` },
        { scale: lift * pressed.get() * mix(dealFrom.scale, 1, d) },
      ],
    };
  });
  // backfaceVisibility alone is unreliable on Android, so each face also hides once edge-on.
  const frontStyle = useAnimatedStyle(() => ({
    opacity: isFrontVisible(angle.get()) ? 1 : 0,
    transform: [{ perspective: cardMotion.perspective }, { rotateY: `${angle.get()}deg` }],
  }));
  const backStyle = useAnimatedStyle(() => ({
    opacity: isFrontVisible(angle.get()) ? 0 : 1,
    transform: [{ perspective: cardMotion.perspective }, { rotateY: `${angle.get() + 180}deg` }],
  }));

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'activate') setFlipped(!isFlipped);
  };

  // The shine follows the finger while one is down, otherwise the phone's movement.
  const shineOut = {
    x: useDerivedValue(() => (shineOpacity.get() > 0 ? shineX.get() : gyroPose.shineX.get())),
    y: useDerivedValue(() => (shineOpacity.get() > 0 ? shineY.get() : gyroPose.shineY.get())),
    opacity: useDerivedValue(() =>
      Math.max(shineOpacity.get(), gyroPose.strength.get() * cardShine.opacity),
    ),
  };
  const shine = { ...shineOut, width, height };
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={describeCard(card, isFlipped)}
        accessibilityHint="Swipe sideways or double tap to flip the card"
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={onAccessibilityAction}
        style={[style, { width, height }, cardStyle]}
      >
        {tiltOn && gyro && <GyroTilt pose={gyroPose} />}
        <View
          pointerEvents="none"
          style={[
            styles.halo,
            gradient(
              `radial-gradient(closest-side, ${card.teamGlow} 0%, ${impact.colors.clear} 100%)`,
            ),
          ]}
        />
        {/*
          The faces turn in 3D inside this plain view, which flattens them into one flat layer
          above the halo. Without it, iOS depth-sorts the halo against a turning face, and the half
          of the face that swings behind the halo's plane shows the halo through it as a block.
          collapsable={false} keeps React Native from optimising the wrapper away.
        */}
        <View style={StyleSheet.absoluteFill} collapsable={false} pointerEvents="none">
          <Animated.View style={[styles.face, frontStyle]} pointerEvents="none">
            <Foil card={card} width={width} height={height} animate={live}>
              <FrontFace card={card} width={width} />
              <Holo width={width} height={height} animate={live} />
              {tiltOn && <Shine side="front" {...shine} />}
            </Foil>
          </Animated.View>
          <Animated.View style={[styles.face, backStyle]} pointerEvents="none">
            <Foil card={card} width={width} height={height} animate={live}>
              <BackFace card={card} width={width} />
              <Holo width={width} height={impact.holoBack * (width / CARD_WIDTH)} animate={live} />
              {tiltOn && <Shine side="back" {...shine} />}
            </Foil>
          </Animated.View>
        </View>
      </Animated.View>
    </GestureDetector>
  );
};

interface GyroValues {
  x: SharedValue<number>;
  y: SharedValue<number>;
  shineX: SharedValue<number>;
  shineY: SharedValue<number>;
  strength: SharedValue<number>;
}

const DEGREES_PER_RADIAN = 180 / Math.PI;

const clampTilt = (degrees: number) => {
  'worklet';
  return Math.min(cardMotion.tiltMax, Math.max(-cardMotion.tiltMax, degrees));
};

/**
 * Reads the phone's rotation sensor and writes a gyro tilt pose, on the UI thread. Mounted only
 * while tilt is on, so the sensor is off under Reduce Motion. The resting angle follows how the
 * phone is held, so only movement tilts the card. Where there is no sensor (web without one),
 * readings stay at zero and the card stays flat.
 */
const GyroTilt = ({ pose }: { pose: GyroValues }) => {
  const rotation = useAnimatedSensor(SensorType.ROTATION, { interval: 'auto' });
  const rest = useSharedValue<Attitude | null>(null);
  useAnimatedReaction(
    () => rotation.sensor.get(),
    (reading) => {
      const now = {
        pitch: reading.pitch * DEGREES_PER_RADIAN,
        roll: reading.roll * DEGREES_PER_RADIAN,
      };
      const base = followRest(rest.get() ?? now, now, cardMotion.gyroRecenter);
      rest.set(base);
      const next = tiltFromAttitude(now, base, cardMotion.gyroRange, cardMotion.tiltMax);
      pose.x.set(next.rotateX);
      pose.y.set(next.rotateY);
      pose.shineX.set(next.shineX);
      pose.shineY.set(next.shineY);
      pose.strength.set(next.strength);
    },
  );
  return null;
};

/**
 * One side of the card, flat and still: no flip, tilt, shine, deal-in or shadow. Capture this
 * (react-native-view-shot `captureRef` on `ref`) for PNG export, so motion effects never bake
 * into the image.
 */
export const AthleteCardFace = ({
  athlete,
  side = 'front',
  width = CARD_WIDTH,
  style,
  ref,
}: AthleteCardFaceProps) => {
  const { card, styles } = useCardModel(athlete, width);
  const isBack = side === 'back';
  const height = cardHeightFor(width);
  return (
    <View
      ref={ref}
      collapsable={false}
      accessible
      accessibilityRole="image"
      accessibilityLabel={describeCard(card, isBack)}
      style={[style, { width, height }, styles.flat]}
    >
      <Foil card={card} width={width} height={height} animate={false}>
        {isBack ? <BackFace card={card} width={width} /> : <FrontFace card={card} width={width} />}
      </Foil>
    </View>
  );
};

interface ShineProps {
  side: CardSide;
  x: DerivedValue<number>;
  y: DerivedValue<number>;
  opacity: DerivedValue<number>;
  width: number;
  height: number;
}

const holoLine = gradientLine(cardShine.holoAngle);
/** Clear at both ends of the band, the holo colours in between. */
const HOLO_STOPS = [
  { offset: cardShine.holoStart, color: c.white, opacity: 0 },
  ...holoStops(),
  { offset: cardShine.holoEnd, color: c.white, opacity: 0 },
];

/**
 * Holo shine: a white hotspot plus an iridescent band, both following the finger or the phone's
 * movement. Static SVG
 * gradients moved with transforms, so it stays on the UI thread. The back face is turned 180°,
 * so it mirrors x.
 */
const Shine = ({ side, x, y, opacity, width, height }: ShineProps) => {
  const spot = Math.max(width, height) * cardShine.highlightRadius * 2;
  const holoW = width * cardShine.holoSpan;
  const holoH = height * cardShine.holoSpan;
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const spotMove = useAnimatedStyle(() => {
    const fx = side === 'front' ? x.get() : 1 - x.get();
    return {
      transform: [
        { translateX: fx * width - spot / 2 },
        { translateY: y.get() * height - spot / 2 },
      ],
    };
  });
  // Same placement as CSS `background-position: x y` on an oversized layer.
  const holoMove = useAnimatedStyle(() => {
    const fx = side === 'front' ? x.get() : 1 - x.get();
    return {
      transform: [{ translateX: (width - holoW) * fx }, { translateY: (height - holoH) * y.get() }],
    };
  });
  const id = `${svgSafeId(useId())}${side}`;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, fade]}>
      <Animated.View style={[shineStyles.layer, { width: holoW, height: holoH }, holoMove]}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={`${id}-holo`} {...holoLine}>
              {HOLO_STOPS.map((stop) => (
                <Stop
                  key={stop.offset}
                  offset={stop.offset}
                  stopColor={stop.color}
                  stopOpacity={stop.opacity}
                />
              ))}
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}-holo)`} />
        </Svg>
      </Animated.View>
      <Animated.View style={[shineStyles.layer, { width: spot, height: spot }, spotMove]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={`${id}-spot`} cx="0.5" cy="0.5" r="0.5">
              <Stop
                offset={0}
                stopColor={cardShine.highlight.color}
                stopOpacity={cardShine.highlight.opacity}
              />
              <Stop offset={1} stopColor={cardShine.highlight.color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id}-spot)`} />
        </Svg>
      </Animated.View>
    </Animated.View>
  );
};

const shineStyles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
});

const createStyles = (k: number) =>
  StyleSheet.create({
    face: {
      ...StyleSheet.absoluteFill,
      borderRadius: impact.radius * k,
      backfaceVisibility: 'hidden',
      boxShadow: cardShadow,
    },
    flat: { borderRadius: impact.radius * k, overflow: 'hidden' },
    halo: {
      position: 'absolute',
      left: '8%',
      right: '8%',
      bottom: -26 * k,
      height: 60 * k,
    },
  });
