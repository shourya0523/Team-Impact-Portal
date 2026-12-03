import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { easing } from '@team-impact/ui-tokens';
import { degreesPerPixel, edgeAmount, isBackAt, settleAngle } from '../athlete-card/flip';
import { describeCard, prepareCard, useFlipState } from '../athlete-card/model';
import type { CardPalette } from '../athlete-card/palette';
import {
  CARD_WIDTH,
  cardHeightFor,
  cardMotion,
  cardShine,
  holoStops,
  impact,
  impactFonts,
  withAlpha,
} from '../athlete-card/spec';
import {
  FLAT_POSE,
  cssLinearEasing,
  dealStart,
  followRest,
  springCurve,
  tiltFromAttitude,
  tiltFromPoint,
  type Attitude,
  type TiltPose,
} from '../athlete-card/tilt';
import type { AthleteCardData } from '../athlete-card/types';
import { BackFace, Foil, FrontFace, Holo } from './ImpactFaces';

/** Drop shadow under the card (mock-up: `drop-shadow(0 24px 40px rgba(0,0,0,0.6))`). */
const cardShadow = `0 24px 40px ${impact.colors.shadeInner}`;

export type CardSide = 'front' | 'back';

export interface AthleteCardProps {
  athlete: AthleteCardData;
  /** Card width in px; height follows CARD_HEIGHT / CARD_WIDTH. */
  width?: number;
  /** Controlled flip state. Omit to let the card manage it. */
  flipped?: boolean;
  defaultFlipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  /** No longer used: the approved card takes its colours from the team, not the photo. */
  palette?: CardPalette;
  /** Tilt (up to `tilt.maxDegrees`) and holo shine under the pointer. Off by default (Signing Day v2: no tilt); never on under Reduce Motion. */
  tilt?: boolean;
  /**
   * On phones and tablets, tilt with the device's movement (`deviceorientation`; iOS asks
   * permission on the first tap). Default on; off under Reduce Motion or with `tilt` off.
   */
  gyro?: boolean;
  /** Deal the card in on mount (card-reveal motion; a fade under Reduce Motion). Default on. */
  dealIn?: boolean;
  className?: string;
  style?: CSSProperties;
}

export interface AthleteCardFaceProps {
  athlete: AthleteCardData;
  side?: CardSide;
  width?: number;
  /** No longer used: the approved card takes its colours from the team, not the photo. */
  palette?: CardPalette;
  className?: string;
  style?: CSSProperties;
}

const bezier = (b: readonly number[]) => `cubic-bezier(${b.join(', ')})`;
const flipEasing = bezier(cardMotion.easing);
const dealEasing = bezier(cardMotion.dealEasing);
const SPRING = springCurve(cardMotion.spring);
/** CSS `linear()` reproduces the spring token; older browsers get the spring-ish bezier instead. */
const springEasing =
  typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)')
    ? cssLinearEasing(SPRING)
    : bezier(easing.spring);
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
/** Horizontal travel before a press becomes a swipe rather than a click. */
const DRAG_SLOP = 8;

const subscribeReducedMotion = (onChange: () => void) => {
  const query = typeof window === 'undefined' ? undefined : window.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && Boolean(window.matchMedia?.(REDUCED_MOTION).matches);
const useReducedMotion = () =>
  useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);

const tiltTransform = (pose: TiltPose) =>
  `perspective(${cardMotion.perspective}px) rotateX(${pose.rotateX}deg) rotateY(${pose.rotateY}deg)`;
const percent = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;
/** CSS custom properties the shine layers read; written straight to the DOM while tilting. */
const shineVars = {
  x: '--ti-card-shine-x',
  y: '--ti-card-shine-y',
  opacity: '--ti-card-shine-o',
} as const;

interface Drag {
  pointerId: number;
  startX: number;
  lastX: number;
  lastTime: number;
  /** px per second, smoothed. */
  velocity: number;
  angle: number;
  active: boolean;
}

/** Shared by the interactive card and the flat face: display data and styles. */
const useCardModel = (athlete: AthleteCardData, width: number) => {
  const card = useMemo(() => prepareCard(athlete), [athlete]);
  const s = useMemo(() => createStyles(width / CARD_WIDTH), [width]);
  return { card, s };
};

/**
 * Web twin of the native AthleteCard: same art, spec, palette and flip geometry. Drag sideways to
 * turn it (mouse or touch), or click / Enter / Space to flip. It deals in on mount, and tilts with
 * a holo shine under the pointer, springing back to flat when the pointer leaves. While dragging
 * or tilting, transforms are written straight to the DOM so React doesn't re-render every frame.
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
  className,
  style,
}: AthleteCardProps) => {
  const { card, s } = useCardModel(athlete, width);
  const height = cardHeightFor(width);
  const [isFlipped, setFlipped] = useFlipState(flipped, defaultFlipped, onFlippedChange);
  const reduceMotion = useReducedMotion();
  const tiltOn = tilt && !reduceMotion;
  const transition = reduceMotion ? 'none' : `transform ${cardMotion.flipDuration}ms ${flipEasing}`;

  // Resting rotation. Clicks, buttons and controlled props turn it half a revolution forward;
  // swipes set it directly (and can turn it backwards).
  const [restAngle, setRestAngle] = useState(isFlipped ? 180 : 0);
  if (isBackAt(restAngle) !== isFlipped) setRestAngle(restAngle + 180);

  const dealRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const flipperRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const settledBySwipe = useRef(false);

  // Card reveal, once, before the first paint so the card never flashes in place first.
  const dealt = useRef(false);
  useLayoutEffect(() => {
    if (dealt.current) return;
    dealt.current = true;
    if (!dealIn) return;
    const from = dealStart(cardMotion.deal, reduceMotion);
    const k = width / CARD_WIDTH;
    dealRef.current?.animate?.(
      [
        {
          opacity: from.opacity,
          transform: `translateY(${from.translateY * k}px) rotate(${from.rotate}deg) scale(${from.scale})`,
        },
        { opacity: 1, transform: 'none' },
      ],
      { duration: cardMotion.dealDuration, easing: dealEasing, fill: 'backwards' },
    );
  }, [dealIn, reduceMotion, width]);

  // The mid-flip lift has no CSS-transition equivalent for click flips, so it runs on the Web
  // Animations API. Swipes already lifted the card while dragging.
  const lastRest = useRef(restAngle);
  useEffect(() => {
    if (lastRest.current === restAngle) return;
    lastRest.current = restAngle;
    if (settledBySwipe.current) {
      settledBySwipe.current = false;
      return;
    }
    if (reduceMotion) return;
    liftRef.current?.animate?.(
      [
        { transform: 'scale(1)' },
        { transform: `scale(${cardMotion.lift})` },
        { transform: 'scale(1)' },
      ],
      { duration: cardMotion.flipDuration, easing: flipEasing },
    );
  }, [restAngle, reduceMotion]);

  /** Follow the pointer (`settle` false) or spring back to flat and fade the shine (`settle`). */
  const setPose = (pose: TiltPose, settle: boolean, shine: number = cardShine.opacity) => {
    const el = tiltRef.current;
    if (!el) return;
    el.style.transition = settle
      ? `transform ${SPRING.durationMs}ms ${springEasing}`
      : `transform ${cardMotion.followDuration}ms linear`;
    el.style.transform = tiltTransform(pose);
    if (!settle) {
      el.style.setProperty(shineVars.x, percent(pose.shineX));
      el.style.setProperty(shineVars.y, percent(pose.shineY));
    }
    el.style.setProperty(shineVars.opacity, settle ? '0' : String(shine));
  };
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const r = event.currentTarget.getBoundingClientRect();
    const pose = tiltFromPoint(
      event.clientX - r.left,
      event.clientY - r.top,
      r.width,
      r.height,
      cardMotion.tiltMax,
    );
    setPose(pose, false);
  };
  const release = () => {
    if (tiltOn) setPose(FLAT_POSE, true);
  };

  // Gyro tilt on touch devices, while no finger is on the card. The resting angle follows how the
  // device is held, so only movement tilts the card.
  useEffect(() => {
    if (
      !tiltOn ||
      !gyro ||
      typeof window === 'undefined' ||
      !('DeviceOrientationEvent' in window)
    ) {
      return;
    }
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    let rest: Attitude | null = null;
    let frame = 0;
    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null || drag.current) return;
      const now = { pitch: event.beta, roll: event.gamma };
      const base = followRest(rest ?? now, now, cardMotion.gyroRecenter);
      rest = base;
      const pose = tiltFromAttitude(now, base, cardMotion.gyroRange, cardMotion.tiltMax);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPose(pose, false, pose.strength * cardShine.opacity));
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      cancelAnimationFrame(frame);
    };
    // setPose only touches refs.
  }, [tiltOn, gyro]);

  /** iOS Safari only sends orientation after the user allows it, and only asks from a tap. */
  const askedGyro = useRef(false);
  const askForGyro = () => {
    if (askedGyro.current || !tiltOn || !gyro || typeof window === 'undefined') return;
    askedGyro.current = true;
    const orientation = window.DeviceOrientationEvent as unknown as
      { requestPermission?: () => Promise<string> } | undefined;
    orientation?.requestPermission?.().catch(() => undefined);
  };

  // Reduce Motion switched on mid-tilt: drop straight back to flat, with no shine.
  useEffect(() => {
    if (tiltOn) return;
    const el = tiltRef.current;
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = tiltTransform(FLAT_POSE);
    el.style.setProperty(shineVars.opacity, '0');
  }, [tiltOn]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.pointerType === 'touch') askForGyro();
    suppressClick.current = false;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocity: 0,
      angle: restAngle,
      active: false,
    };
    if (tiltOn) follow(event);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) {
      // Hovering with a mouse or pen: tilt toward it.
      if (!d && tiltOn) follow(event);
      return;
    }
    const flipper = flipperRef.current;
    const lift = liftRef.current;
    if (!flipper || !lift) return;
    const dx = event.clientX - d.startX;
    if (!d.active) {
      if (Math.abs(dx) < DRAG_SLOP) {
        if (tiltOn) follow(event);
        return;
      }
      // A swipe: the card turns instead, so let go of the tilt first.
      d.active = true;
      release();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      flipper.style.transition = 'none';
      lift.style.transition = 'none';
    }
    const dt = event.timeStamp - d.lastTime;
    if (dt > 0) d.velocity = 0.8 * (((event.clientX - d.lastX) / dt) * 1000) + 0.2 * d.velocity;
    d.lastX = event.clientX;
    d.lastTime = event.timeStamp;
    d.angle = restAngle + dx * degreesPerPixel(width);
    flipper.style.transform = `rotateY(${d.angle}deg)`;
    lift.style.transform = `scale(${1 + (cardMotion.lift - 1) * edgeAmount(d.angle)})`;
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    drag.current = null;
    // A mouse keeps hovering after a click, so it keeps the tilt; touch and pen let go.
    if (event.pointerType !== 'mouse' || event.type === 'pointercancel') release();
    const flipper = flipperRef.current;
    const lift = liftRef.current;
    if (!d.active || !flipper || !lift) return;
    suppressClick.current = true;
    const target = settleAngle(d.angle, d.velocity * degreesPerPixel(width), restAngle);
    flipper.style.transition = transition;
    flipper.style.transform = `rotateY(${target}deg)`;
    lift.style.transition = transition;
    lift.style.transform = 'scale(1)';
    if (target !== restAngle) {
      settledBySwipe.current = true;
      setRestAngle(target);
      setFlipped(isBackAt(target));
    }
  };

  const onPointerLeave = () => {
    if (!drag.current?.active) release();
  };

  const onClick = () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setFlipped(!isFlipped);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setFlipped(!isFlipped);
  };

  const radius = impact.radius * (width / CARD_WIDTH);
  const live = !reduceMotion;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isFlipped}
      aria-label={describeCard(card, isFlipped)}
      aria-description="Drag sideways or press to flip the card"
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={onPointerLeave}
      className={className}
      style={{
        width,
        height,
        position: 'relative',
        cursor: 'grab',
        touchAction: 'pan-y',
        borderRadius: radius,
        fontFamily: impactFonts.web.ui,
        WebkitTapHighlightColor: 'transparent',
        userSelect: 'none',
        ...style,
      }}
    >
      <div
        aria-hidden
        style={{
          ...s.halo,
          backgroundImage: `radial-gradient(closest-side, ${card.teamGlow} 0%, ${impact.colors.clear} 100%)`,
        }}
      />
      <div ref={dealRef} style={s.fill}>
        <div
          ref={tiltRef}
          style={{
            ...s.fill,
            transformStyle: 'preserve-3d',
            transform: tiltTransform(FLAT_POSE),
            ...({
              [shineVars.x]: '50%',
              [shineVars.y]: '50%',
              [shineVars.opacity]: '0',
            } as CSSProperties),
          }}
        >
          <div ref={liftRef} style={{ ...s.fill, transformStyle: 'preserve-3d' }}>
            <div
              ref={flipperRef}
              style={{
                ...s.fill,
                position: 'relative',
                transformStyle: 'preserve-3d',
                transform: `rotateY(${restAngle}deg)`,
                transition,
              }}
            >
              <div style={s.face} aria-hidden={isFlipped} data-face="front">
                <Foil card={card} width={width} height={height} animate={live}>
                  <FrontFace card={card} width={width} />
                  <Holo width={width} height={height} animate={live} />
                  {tiltOn && <Shine side="front" radius={radius} />}
                </Foil>
              </div>
              <div
                style={{ ...s.face, transform: 'rotateY(180deg)' }}
                aria-hidden={!isFlipped}
                data-face="back"
              >
                <Foil card={card} width={width} height={height} animate={live}>
                  <BackFace card={card} width={width} />
                  <Holo
                    width={width}
                    height={impact.holoBack * (width / CARD_WIDTH)}
                    animate={live}
                  />
                  {tiltOn && <Shine side="back" radius={radius} />}
                </Foil>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/**
 * One side of the card, flat and still: no flip, tilt, shine, deal-in or shadow. For image
 * export and print, so motion effects never bake into the picture.
 */
export const AthleteCardFace = ({
  athlete,
  side = 'front',
  width = CARD_WIDTH,
  className,
  style,
}: AthleteCardFaceProps) => {
  const { card, s } = useCardModel(athlete, width);
  const isBack = side === 'back';
  const height = cardHeightFor(width);
  return (
    <div
      role="img"
      aria-label={describeCard(card, isBack)}
      data-face={side}
      className={className}
      style={{
        ...s.flatFace,
        width,
        height,
        fontFamily: impactFonts.web.ui,
        ...style,
      }}
    >
      <Foil card={card} width={width} height={height} animate={false}>
        {isBack ? <BackFace card={card} width={width} /> : <FrontFace card={card} width={width} />}
      </Foil>
    </div>
  );
};

/**
 * Holo shine: a white hotspot plus an iridescent band, both centred on the pointer. The back face
 * is mirrored (it's turned 180°), so its hotspot uses the mirrored x.
 */
const Shine = ({ side, radius }: { side: CardSide; radius: number }) => {
  const x = side === 'front' ? `var(${shineVars.x}, 50%)` : `calc(100% - var(${shineVars.x}, 50%))`;
  const y = `var(${shineVars.y}, 50%)`;
  const span = `${cardShine.holoSpan * 100}%`;
  const highlight = withAlpha(cardShine.highlight.color, cardShine.highlight.opacity);
  const holo = holoStops()
    .map((stop) => `${withAlpha(stop.color, stop.opacity)} ${(stop.offset * 100).toFixed(1)}%`)
    .join(', ');
  return (
    <div
      aria-hidden
      data-shine={side}
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: radius,
        pointerEvents: 'none',
        mixBlendMode: 'overlay',
        opacity: `var(${shineVars.opacity}, 0)`,
        transition: `opacity ${cardMotion.shineFade}ms linear`,
        backgroundImage: [
          `radial-gradient(circle at ${x} ${y}, ${highlight} 0%, transparent ${cardShine.highlightRadius * 100}%)`,
          `linear-gradient(${cardShine.holoAngle}deg, transparent ${cardShine.holoStart * 100}%, ${holo}, transparent ${cardShine.holoEnd * 100}%)`,
        ].join(', '),
        backgroundSize: `100% 100%, ${span} ${span}`,
        backgroundPosition: `0 0, ${x} ${y}`,
        backgroundRepeat: 'no-repeat',
      }}
    />
  );
};

// Mirrors createStyles in ../native/AthleteCard.tsx; keep the two in step.
const createStyles = (k: number) =>
  ({
    fill: { width: '100%', height: '100%' },
    face: {
      position: 'absolute',
      inset: 0,
      borderRadius: impact.radius * k,
      backfaceVisibility: 'hidden',
      WebkitBackfaceVisibility: 'hidden',
      boxShadow: cardShadow,
    },
    flatFace: { position: 'relative', borderRadius: impact.radius * k, overflow: 'hidden' },
    halo: {
      position: 'absolute',
      left: '8%',
      right: '8%',
      bottom: -26 * k,
      height: 60 * k,
      pointerEvents: 'none',
    },
  }) satisfies Record<string, CSSProperties>;
