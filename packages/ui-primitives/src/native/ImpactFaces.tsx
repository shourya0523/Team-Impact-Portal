import { useEffect, useId, useMemo, type ReactNode } from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import type { PreparedCard } from '../athlete-card/model';
import { svgSafeId } from '../athlete-card/patterns';
import {
  CARD_WIDTH,
  foilGradient,
  foilSpan,
  holoGradient,
  impact,
  impactFonts,
  impactText,
  type ImpactTextVariant,
} from '../athlete-card/spec';
import teamImpactLogo from '../../assets/team-impact-logo.png';

const c = impact.colors;
const LOGO_ASPECT = 1295 / 1499;

/** A CSS gradient as a view background: `backgroundImage` on web, React Native's own on native. */
const gradient = (css: string): ViewStyle =>
  Platform.OS === 'web'
    ? ({ backgroundImage: css } as ViewStyle)
    : { experimental_backgroundImage: css };

/** One type style from `impactText`, scaled. */
export const impactType = (variant: ImpactTextVariant, k: number): TextStyle => {
  const t = impactText[variant];
  const family =
    t.face === 'numeral'
      ? impactFonts.native.numeral
      : t.face === 'display'
        ? impactFonts.native.display
        : 'weight' in t && t.weight === 500
          ? impactFonts.native.ui500
          : impactFonts.native.ui700;
  return {
    fontFamily: family,
    fontSize: t.fontSize * k,
    lineHeight: t.lineHeight * k,
    letterSpacing: ('letterSpacing' in t ? t.letterSpacing : 0) * k,
    textTransform: 'uppercase' in t && t.uppercase ? 'uppercase' : 'none',
  };
};

const useFaceStyles = (k: number) => useMemo(() => createStyles(k), [k]);

/**
 * The foil frame: the card's outer edge in the accent, white and the team's light. The gradient sits
 * on a layer `foilSpan` cards wide that slides to and fro (transform only), so the colours move
 * round the edge. Still when `animate` is off (reduced motion, PNG export).
 */
export function Foil({
  card,
  width,
  height,
  animate,
  children,
}: {
  card: PreparedCard;
  width: number;
  height: number;
  animate: boolean;
  children: ReactNode;
}) {
  const s = useFaceStyles(width / CARD_WIDTH);
  const x = useSharedValue(0);
  useEffect(() => {
    if (!animate) {
      x.set(0);
      return;
    }
    x.set(
      withRepeat(
        withTiming(1, { duration: impact.foilPeriod / 2, easing: Easing.linear }),
        -1,
        true,
      ),
    );
    return () => cancelAnimation(x);
  }, [animate, x]);
  const slide = useAnimatedStyle(() => ({
    transform: [{ translateX: -x.get() * width * (foilSpan - 1) }],
  }));
  return (
    <View style={[s.foil, { width, height }]}>
      <Animated.View
        style={[
          s.foilLayer,
          { width: width * foilSpan },
          gradient(foilGradient(c.accent, card.teamLight)),
          slide,
        ]}
      />
      <View style={s.inner}>{children}</View>
    </View>
  );
}

/**
 * Holo sheen: an iridescent band that sweeps across now and then (screen blend, transform only).
 * Not drawn at all when `animate` is off: no sheen under reduced motion, none in an export.
 */
export function Holo({
  width,
  height,
  animate,
}: {
  width: number;
  height: number;
  animate: boolean;
}) {
  const x = useSharedValue(0);
  useEffect(() => {
    if (!animate) return;
    x.set(
      withRepeat(
        withSequence(
          withTiming(0, { duration: 0 }),
          withTiming(1, {
            duration: impact.holoPeriod * 0.55,
            easing: Easing.bezier(0.2, 0, 0, 1),
          }),
          withTiming(1, { duration: impact.holoPeriod * 0.45 }),
        ),
        -1,
      ),
    );
    return () => cancelAnimation(x);
  }, [animate, x]);
  // The band's centre sits at 1.5 widths into its layer; sweep it from right of the card to left.
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: (-0.2 - 1.6 * x.get()) * width }],
  }));
  if (!animate) return null;
  return (
    <View pointerEvents="none" style={[styles.holoClip, { height }]}>
      <Animated.View
        style={[styles.holo, { width: width * 3, height }, gradient(holoGradient()), sweep]}
      />
    </View>
  );
}

/** The surname in the jersey face, white fading into the team's light (an SVG text gradient). */
function Surname({ card, k }: { card: PreparedCard; k: number }) {
  const id = svgSafeId(useId());
  const size = card.surname.fontSize * k;
  const height = size * 0.82;
  const room = impact.surname.room * k;
  return (
    <Svg width={room} height={height} aria-hidden>
      <Defs>
        <LinearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset={0} stopColor={c.white} />
          <Stop offset={0.4} stopColor={c.white} />
          <Stop offset={1} stopColor={card.teamLight} />
        </LinearGradient>
      </Defs>
      <SvgText
        x={0}
        y={size * 0.8}
        fill={`url(#${id}g)`}
        fontFamily={impactFonts.native.numeral}
        fontSize={size}
        letterSpacing={size * 0.04}
        {...(card.surname.squeeze ? { textLength: room, lengthAdjust: 'spacingAndGlyphs' } : null)}
      >
        {card.lastName.toUpperCase()}
      </SvgText>
    </Svg>
  );
}

/**
 * Front: the photo in an inset window (hairline, inner shade, the team's glow at two corners), a
 * header with the logo, "Impact Card / Season 2026" and the jersey number, and the glass name panel.
 * No photo: the window shows the initials on the team's glow instead of going blank.
 */
export function FrontFace({ card, width }: { card: PreparedCard; width: number }) {
  const k = width / CARD_WIDTH;
  const s = useFaceStyles(k);
  return (
    <View style={s.fill}>
      <View
        style={[
          s.window,
          !card.photoUri && gradient(`linear-gradient(160deg, ${card.teamGlow} 0%, ${c.face} 78%)`),
        ]}
      >
        {card.photoUri ? (
          <Image
            source={{ uri: card.photoUri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <View style={s.fallback}>
            <Text style={s.initials} aria-hidden>
              {card.initials}
            </Text>
          </View>
        )}
        <View
          style={[
            StyleSheet.absoluteFill,
            gradient(
              `linear-gradient(180deg, ${c.shadeTop} 0%, ${c.clear} 30%, ${c.shadeMid} 60%, ${c.shadeBottom} 100%)`,
            ),
          ]}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            s.softLight,
            gradient(
              `radial-gradient(110% 80% at 0% 0%, ${card.teamGlow} 0%, ${c.clear} 55%), radial-gradient(110% 80% at 100% 100%, ${card.teamGlow} 0%, ${c.clear} 55%)`,
            ),
          ]}
        />
        <View style={s.windowEdge} />
      </View>

      <View style={s.header}>
        <View style={s.brand}>
          <Image
            source={teamImpactLogo}
            style={s.logo}
            resizeMode="contain"
            accessibilityLabel="Team IMPACT"
            accessibilityIgnoresInvertColors
          />
          <View>
            <Text style={s.headerTitle}>Impact Card</Text>
            {card.seasonLine && <Text style={s.headerSeason}>{card.seasonLine}</Text>}
          </View>
        </View>
        {card.jerseyDigits && (
          <Text style={s.jersey} aria-hidden>
            {card.jerseyDigits}
          </Text>
        )}
      </View>

      <View
        style={[
          s.panel,
          gradient(`linear-gradient(165deg, ${card.teamGlow} 0%, ${c.panelBase} 72%)`),
        ]}
      >
        <View>
          <Text style={s.firstName} numberOfLines={1}>
            {card.firstName}
          </Text>
          <Surname card={card} k={k} />
        </View>
        {(card.position || card.teamLabel) && (
          <Text style={s.posLine} numberOfLines={1}>
            {card.position ? <Text style={s.accent}>{card.position}</Text> : null}
            {card.position && card.teamLabel ? ' · ' : ''}
            {card.teamLabel}
          </Text>
        )}
        {card.cells.length > 0 && (
          <Text style={s.cells} numberOfLines={1}>
            {card.cells.map((cell, i) => (
              <Text key={cell.label}>
                {i > 0 ? <Text style={s.dot}> · </Text> : null}
                <Text style={s.cellLabel}>{cell.label}</Text> {cell.value}
              </Text>
            ))}
          </Text>
        )}
      </View>
    </View>
  );
}

/**
 * Back: a solid dark face so every line reads: the name and logo, experience rows (white role,
 * pale organisation and dates), skills, what they're looking for, contact when shared, and where
 * they're from at the foot. Accent labels; a ghost jersey number behind the copy.
 */
export function BackFace({ card, width }: { card: PreparedCard; width: number }) {
  const s = useFaceStyles(width / CARD_WIDTH);
  const chips = [...card.skills, ...card.interests];
  const rows = card.experience.slice(0, card.contact.length > 0 ? 2 : 3);
  return (
    <View style={[s.fill, gradient(`linear-gradient(160deg, ${c.backTop} 0%, ${c.face} 62%)`)]}>
      {card.jerseyDigits && (
        <Text style={s.ghost} aria-hidden>
          {card.jerseyDigits}
        </Text>
      )}
      <View style={s.back}>
        <View style={s.backHeader}>
          <Text style={s.backName} numberOfLines={1} adjustsFontSizeToFit>
            {card.fullName}
          </Text>
          <Image
            source={teamImpactLogo}
            style={s.backLogo}
            resizeMode="contain"
            accessibilityLabel="Team IMPACT"
            accessibilityIgnoresInvertColors
          />
        </View>
        {rows.length > 0 && (
          <>
            <Text style={s.label}>Experience</Text>
            {rows.map((entry, i) => (
              <View key={`${i}-${entry.role}`} style={s.row}>
                <Text style={s.role} numberOfLines={1}>
                  {entry.role}
                </Text>
                {(entry.organization || entry.period) && (
                  <Text style={s.org} numberOfLines={1}>
                    {[entry.organization, entry.period].filter(Boolean).join(' · ')}
                  </Text>
                )}
              </View>
            ))}
          </>
        )}
        {chips.length > 0 && (
          <>
            <Text style={s.label}>Skills</Text>
            <View style={s.chips}>
              {chips.map((chip, i) => (
                <Text key={`${i}-${chip}`} style={s.chip} numberOfLines={1}>
                  {chip}
                </Text>
              ))}
            </View>
          </>
        )}
        {card.about && (
          <>
            <Text style={s.label}>{card.about.label}</Text>
            <Text style={s.about} numberOfLines={2}>
              {card.about.text}
            </Text>
          </>
        )}
        {card.contact.length > 0 && (
          <>
            <Text style={s.label}>Contact</Text>
            {card.contact.map((line) => (
              <Text key={line.label} style={s.org} numberOfLines={1}>
                <Text style={s.contactLabel}>{line.label} </Text>
                {line.value}
              </Text>
            ))}
          </>
        )}
        {card.footer && (
          <Text style={s.footer} numberOfLines={1}>
            {card.footer}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  holoClip: { position: 'absolute', left: 0, top: 0, right: 0, overflow: 'hidden' },
  holo: { position: 'absolute', left: 0, top: 0, mixBlendMode: 'screen' },
});

const createStyles = (k: number) => {
  const shadow: TextStyle = {
    textShadowColor: c.textShadow,
    textShadowOffset: { width: 0, height: 1 * k },
    textShadowRadius: 10 * k,
  };
  const inner = (impact.radius - impact.foil) * k;
  return StyleSheet.create({
    foil: { borderRadius: impact.radius * k, overflow: 'hidden' },
    foilLayer: { position: 'absolute', left: 0, top: 0, bottom: 0 },
    inner: {
      position: 'absolute',
      left: impact.foil * k,
      top: impact.foil * k,
      right: impact.foil * k,
      bottom: impact.foil * k,
      borderRadius: inner,
      overflow: 'hidden',
      backgroundColor: c.face,
    },
    fill: { ...StyleSheet.absoluteFill },
    window: {
      position: 'absolute',
      left: impact.window.inset * k,
      top: impact.window.inset * k,
      right: impact.window.inset * k,
      bottom: impact.window.inset * k,
      borderRadius: impact.window.radius * k,
      overflow: 'hidden',
      backgroundColor: c.face,
    },
    softLight: { mixBlendMode: 'soft-light' },
    windowEdge: {
      ...StyleSheet.absoluteFill,
      borderRadius: impact.window.radius * k,
      boxShadow: [
        {
          offsetX: 0,
          offsetY: 0,
          blurRadius: 0,
          spreadDistance: 1,
          color: c.hairline,
          inset: true,
        },
        {
          offsetX: 0,
          offsetY: 0,
          blurRadius: impact.window.shade * k,
          color: c.shadeInner,
          inset: true,
        },
      ],
    },
    fallback: {
      ...StyleSheet.absoluteFill,
      bottom: '30%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    initials: { ...impactType('initials', k), color: c.hairline },
    header: {
      position: 'absolute',
      left: impact.header.x * k,
      right: impact.header.numberRight * k,
      top: impact.header.top * k,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: impact.header.gap * k },
    logo: { height: impact.header.logo * k, width: impact.header.logo * LOGO_ASPECT * k },
    headerTitle: { ...impactType('headerTitle', k), ...shadow, color: c.white },
    headerSeason: { ...impactType('headerSeason', k), ...shadow, color: c.accent },
    jersey: { ...impactType('jersey', k), ...shadow, color: c.white },
    panel: {
      position: 'absolute',
      left: impact.panel.inset * k,
      right: impact.panel.inset * k,
      bottom: impact.panel.inset * k,
      paddingHorizontal: impact.panel.padX * k,
      paddingVertical: impact.panel.padY * k,
      borderRadius: impact.panel.radius * k,
      gap: impact.panel.gap * k,
      boxShadow: [
        { offsetX: 0, offsetY: 1, blurRadius: 0, color: c.panelHighlight, inset: true },
        {
          offsetX: 0,
          offsetY: 0,
          blurRadius: 0,
          spreadDistance: 1,
          color: c.panelEdge,
          inset: true,
        },
      ],
    },
    firstName: { ...impactType('firstName', k), color: c.soft },
    posLine: { ...impactType('posLine', k), color: c.white },
    accent: { color: c.accent },
    cells: {
      ...impactType('cells', k),
      color: c.white,
      marginTop: 3 * k,
      paddingTop: impact.panel.rule * k,
      borderTopWidth: 1,
      borderTopColor: c.rule,
    },
    cellLabel: { ...impactType('cellLabel', k), color: c.soft },
    dot: { color: c.dot },

    ghost: {
      ...impactType('ghost', k),
      position: 'absolute',
      right: impact.ghost.right * k,
      bottom: impact.ghost.bottom * k,
      color: c.ghost,
    },
    back: {
      flex: 1,
      paddingHorizontal: impact.back.padX * k,
      paddingVertical: impact.back.padY * k,
      gap: impact.back.gap * k,
    },
    backHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8 * k,
    },
    backName: { ...impactType('backName', k), color: c.white, flexShrink: 1 },
    backLogo: { height: impact.back.logo * k, width: impact.back.logo * LOGO_ASPECT * k },
    label: { ...impactType('backLabel', k), color: c.accent, marginTop: 4 * k },
    row: {
      gap: 2 * k,
      paddingVertical: impact.back.row * k,
      borderTopWidth: 1,
      borderTopColor: c.backRule,
    },
    role: { ...impactType('role', k), color: c.white },
    org: { ...impactType('org', k), color: c.soft },
    contactLabel: { color: c.accent },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: impact.back.chipGap * k,
      height: impact.back.chip * k,
      overflow: 'hidden',
    },
    chip: {
      ...impactType('chip', k),
      height: impact.back.chip * k,
      paddingHorizontal: impact.back.chipPadX * k,
      borderRadius: 4 * k,
      borderWidth: 1,
      borderColor: c.chipEdge,
      backgroundColor: c.chip,
      color: c.white,
      overflow: 'hidden',
    },
    about: { ...impactType('about', k), color: c.white },
    footer: {
      ...impactType('footer', k),
      color: c.soft,
      marginTop: 'auto',
      paddingTop: 8 * k,
      borderTopWidth: 1,
      borderTopColor: c.backRule,
    },
  });
};
