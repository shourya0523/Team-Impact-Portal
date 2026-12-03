import { Image, View, useWindowDimensions } from 'react-native';
import type { CardFace } from '@team-impact/contracts';
import { AthleteCard } from '@team-impact/ui-primitives/native';
import { alpha, colors, radius, spacing } from '@team-impact/ui-tokens';
import { toCardData } from '@/components/cardData';
import { HintPill } from '@/components/stage';
import { gradient, Icon, LitEdge, Logo, makeStyles, Text, useReducedMotion, useStage } from '@/ui';

/** Card widths in the mock-ups: the profile hero, the Me row thumbnail, the "no card" ghost. */
const HERO_WIDTH = 290;
export const MINI_WIDTH = 56;
const GHOST_WIDTH = 220;
/** Height / width of every card face (mock-up `mini_card`, `ghost_card`). */
const CARD_RATIO = 1.4;
/** The stage light behind a hero card (mock-up `stage`): this wide and tall, nudged up. */
const GLOW = { width: 460, height: 560, lift: 30 };
/** The foil frame around a card face and the team stripe down its left edge. */
const FOIL = 2;
const STRIPE = 4;
const GHOST_STRIPE = 9;
const GHOST_RING = 90;

/** The foil frame (accent into the team light) the mock-up draws around every card face. */
const useFoil = () => {
  const stage = useStage();
  return gradient(`linear-gradient(135deg, ${stage.accent} 0%, ${stage.light} 100%)`);
};

/**
 * The stage for a live card (mock-up `stage` + `fliphint`): a cone of team light from above, a lit
 * floor line, the card (flip, drag and shine from the primitive) and the flip hint under it.
 */
export function CardStage({
  face,
  contact,
}: {
  face: CardFace;
  /** Only the channels the viewer may see; the card's back shows them. */
  contact?: { email?: string | null; phone?: string | null; linkedinUrl?: string | null };
}) {
  const styles = useStyles();
  const stage = useStage();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  return (
    <View>
      <View style={styles.stage}>
        <View
          pointerEvents="none"
          style={[
            styles.glow,
            gradient(
              `radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} 100%)`,
            ),
          ]}
        />
        <AthleteCard
          athlete={toCardData(face, contact)}
          width={Math.min(width - spacing.md * 2, HERO_WIDTH)}
          reduceMotion={reduceMotion}
        />
        <View style={styles.hint}>
          <HintPill>Tap or swipe the card to see the back.</HintPill>
        </View>
      </View>
      <LitEdge height={STRIPE / 2} />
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
  const stage = useStage();
  const foil = useFoil();
  return (
    <View
      aria-hidden
      style={[styles.mini, foil, { width, height: Math.round(width * CARD_RATIO) }]}
    >
      <View style={styles.miniFace}>
        {photoUrl && (
          <Image source={{ uri: photoUrl }} style={styles.fill} accessibilityIgnoresInvertColors />
        )}
        <View
          style={[
            styles.fill,
            gradient(
              `linear-gradient(180deg, ${alpha(colors.black, 0.45)} 0%, ${alpha(colors.black, 0)} 35%, ${alpha(colors.black, 0.8)} 100%)`,
            ),
          ]}
        />
        <View
          style={[
            styles.stripe,
            gradient(`linear-gradient(180deg, ${stage.accent} 0%, ${stage.light} 100%)`),
          ]}
        />
        {number ? (
          <Text variant="numeral" size="count" color="onFill" style={styles.miniNumber}>
            {number}
          </Text>
        ) : null}
        <Text
          variant="display"
          size="xs"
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
  const stage = useStage();
  const foil = useFoil();
  return (
    <View style={styles.stage}>
      <View
        pointerEvents="none"
        style={[
          styles.glow,
          gradient(`radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} 100%)`),
        ]}
      />
      <View
        aria-hidden
        style={[styles.ghost, foil, { width: GHOST_WIDTH, height: GHOST_WIDTH * CARD_RATIO }]}
      >
        <View style={styles.ghostFace}>
          <View
            style={[
              styles.ghostStripe,
              gradient(`linear-gradient(180deg, ${stage.accent} 0%, ${stage.light} 100%)`),
            ]}
          />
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
      <View style={styles.floor}>
        <LitEdge height={STRIPE / 2} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  grow: { flex: 1 },
  fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  stage: {
    alignItems: 'center',
    paddingTop: spacing.lg - spacing.tight,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  glow: {
    position: 'absolute',
    top: -GLOW.lift,
    alignSelf: 'center',
    width: GLOW.width,
    height: GLOW.height,
    opacity: 0.9,
  },
  hint: { marginTop: spacing.sm },
  floor: { alignSelf: 'stretch', marginTop: spacing.sm },
  mini: { padding: FOIL, borderRadius: radius.box },
  miniFace: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radius.control,
    backgroundColor: colors.card.surface,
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
