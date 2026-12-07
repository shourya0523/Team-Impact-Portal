import type { ReactNode } from 'react';
import { Image, View } from 'react-native';
import { useImageSource } from '@/hooks/useImageSource';
import { alpha, colors, radius, spacing } from '@team-impact/ui-tokens';
import { gradient, Icon, LitEdge, Logo, makeStyles, Text, useStage } from '@/ui';

/**
 * The Impact Card's surroundings, shared by the Card tab, the card flows, Me and profiles: the
 * stage a card stands on (mock-up `stage`), the small card face in rows (`mini_card`) and the card
 * before it exists (`ghost_card`). Colours come from the stage light; the faces keep their dark
 * card colours in both themes.
 */

/** The team glow behind a card: this wide and tall, nudged up. */
const GLOW = { width: 460, height: 560, lift: 30 };
/** Height / width of every card face. */
const CARD_RATIO = 1.4;
/** Mini card width in rows (mock-up `mini_card`, 56). */
export const MINI_WIDTH = 56;
/** A mini card at least this wide sets its number and name a step larger. */
const BIG_MINI = 80;
const GHOST_WIDTH = 220;
/** The foil frame around a card face and the team stripe down its left edge. */
const FOIL = 2;
const STRIPE = 4;
const GHOST_STRIPE = 9;
const GHOST_RING = 90;

/** The foil frame (accent into the team light) the mock-up draws around every card face. */
const useFoil = () => {
  const stage = useStage();
  return {
    frame: gradient(`linear-gradient(135deg, ${stage.accent} 0%, ${stage.light} 100%)`),
    stripe: gradient(`linear-gradient(180deg, ${stage.accent} 0%, ${stage.light} 100%)`),
  };
};

/**
 * A card on the stage: the foundation's team glow behind it and a lit line across the screen under
 * it, never a colour of its own. `inGutter` lets the line run past the screen gutter it sits in.
 */
export function CardStage({
  children,
  tight,
  inGutter,
}: {
  children: ReactNode;
  tight?: boolean;
  inGutter?: boolean;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={[styles.stage, tight && styles.tight]}>
      <View
        pointerEvents="none"
        style={[
          styles.glow,
          gradient(`radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} 100%)`),
        ]}
      />
      <View style={[styles.edge, inGutter && styles.edgeBleed]}>
        <LitEdge />
      </View>
      {children}
    </View>
  );
}

/**
 * The small card face in a row (mock-up `mini_card`): foil frame, the photo (or the card's dark
 * face), the team stripe, the jersey number and the surname. Decorative: the row names the card.
 */
export function MiniCard({
  number,
  surname,
  photoUrl,
  width = MINI_WIDTH,
}: {
  number?: string | null;
  surname: string;
  photoUrl?: string | null;
  width?: number;
}) {
  const styles = useStyles();
  const foil = useFoil();
  const { source: photo, onError: onPhotoError } = useImageSource(photoUrl);
  const big = width > BIG_MINI;
  return (
    <View
      aria-hidden
      style={[styles.mini, foil.frame, { width, height: Math.round(width * CARD_RATIO) }]}
    >
      <View style={styles.miniFace}>
        {photo && (
          <Image
            source={photo}
            onError={onPhotoError}
            style={styles.fill}
            accessibilityIgnoresInvertColors
          />
        )}
        <View
          style={[
            styles.fill,
            gradient(
              `linear-gradient(180deg, ${alpha(colors.black, 0.45)} 0%, ${alpha(colors.black, 0)} 35%, ${alpha(colors.black, 0.8)} 100%)`,
            ),
          ]}
        />
        <View style={[styles.stripe, foil.stripe]} />
        {number ? (
          <Text
            variant="numeral"
            size={big ? 'md' : 'count'}
            color="onFill"
            style={styles.miniNumber}
          >
            {number}
          </Text>
        ) : null}
        <Text
          variant="display"
          size={big ? 'sm' : 'xs'}
          color="onFill"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.miniName}
        >
          {surname}
        </Text>
      </View>
    </View>
  );
}

/**
 * The card before it exists (mock-up `ghost_card`): the foil frame and stripe are there, the face
 * waits for a photo and a name.
 */
export function GhostCard({ season }: { season?: number }) {
  const styles = useStyles();
  const foil = useFoil();
  return (
    <CardStage>
      <View
        aria-hidden
        style={[styles.ghost, foil.frame, { width: GHOST_WIDTH, height: GHOST_WIDTH * CARD_RATIO }]}
      >
        <View style={styles.ghostFace}>
          <View style={[styles.ghostStripe, foil.stripe]} />
          <View style={styles.ghostTop}>
            <Logo size="xs" variant="dark" />
            <View style={styles.grow}>
              <Text variant="eyebrow" color="onFill" numberOfLines={1}>
                Impact Card
              </Text>
              {season ? (
                <Text variant="eyebrow" color="onFill" numberOfLines={1}>
                  Season {season}
                </Text>
              ) : null}
            </View>
            <Text variant="numeral" size="md" style={styles.ghostNumber}>
              00
            </Text>
          </View>
          <View style={styles.ghostPhoto}>
            <Icon name="person" size={32} color={colors.card.textMuted} />
          </View>
          <View style={styles.ghostName}>
            <Text
              variant="display"
              size="md"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={styles.ghostNameText}
            >
              Your name
            </Text>
            <View style={[styles.line, styles.lineLong]} />
            <View style={[styles.line, styles.lineShort]} />
          </View>
        </View>
      </View>
    </CardStage>
  );
}

const useStyles = makeStyles(() => ({
  grow: { flex: 1 },
  fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  stage: {
    alignItems: 'center',
    paddingTop: spacing.lg - spacing.tight,
    paddingBottom: spacing.xl - spacing['2xs'],
  },
  tight: { paddingTop: spacing.tight, paddingBottom: spacing.lg - spacing['2xs'] },
  glow: {
    position: 'absolute',
    top: -GLOW.lift,
    alignSelf: 'center',
    width: GLOW.width,
    height: GLOW.height,
    opacity: 0.9,
  },
  edge: { position: 'absolute', left: 0, right: 0, bottom: spacing.sm },
  edgeBleed: { left: -spacing.md, right: -spacing.md },
  mini: { padding: FOIL, borderRadius: radius.box },
  miniFace: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radius.control,
    backgroundColor: colors.card.face,
  },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: STRIPE },
  miniNumber: { position: 'absolute', right: spacing.tight, top: spacing['2xs'] },
  miniName: {
    position: 'absolute',
    left: spacing.snug - spacing['2xs'],
    right: spacing.tight,
    bottom: spacing.tight,
  },
  ghost: { padding: FOIL, borderRadius: radius.box },
  ghostFace: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radius.box,
    backgroundColor: colors.card.surfaceRaised,
    paddingLeft: GHOST_STRIPE + spacing.snug,
    paddingRight: spacing.snug,
    paddingVertical: spacing.snug,
    justifyContent: 'space-between',
  },
  ghostStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: GHOST_STRIPE },
  ghostTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  ghostNumber: { color: alpha(colors.white, 0.18) },
  ghostPhoto: {
    alignSelf: 'center',
    width: GHOST_RING,
    height: GHOST_RING,
    borderRadius: GHOST_RING / 2,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: alpha(colors.white, 0.4),
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostName: {
    gap: spacing.sm,
    padding: spacing.snug,
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: alpha(colors.white, 0.22),
    backgroundColor: alpha(colors.white, 0.08),
  },
  ghostNameText: { color: alpha(colors.white, 0.7) },
  line: {
    height: spacing.snug,
    borderRadius: radius.tag,
    backgroundColor: alpha(colors.white, 0.14),
  },
  lineLong: { width: '70%' },
  lineShort: { width: '45%' },
}));
