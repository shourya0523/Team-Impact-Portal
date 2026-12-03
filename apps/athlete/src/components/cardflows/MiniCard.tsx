import { Image, View } from 'react-native';
import { alpha, colors, radius, spacing } from '@team-impact/ui-tokens';
import { gradient, makeStyles, Text, useStage } from '@/ui';

/** Height / width of a card face. */
const RATIO = 1.4;
const FOIL = 2;
const STRIPE = 4;

/**
 * A small card face for season history and lists (mock-up `mini_card`): the foil frame (accent into
 * the team light), the photo or the card's dark face, the team stripe, the jersey number and the
 * surname. Decorative: the row beside it names the card.
 */
export function MiniCard({
  number,
  surname,
  photoUrl,
  width,
}: {
  number?: string | null;
  surname: string;
  photoUrl?: string | null;
  width: number;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View
      aria-hidden
      style={[
        styles.foil,
        gradient(`linear-gradient(135deg, ${stage.accent} 0%, ${stage.light} 100%)`),
        { width, height: Math.round(width * RATIO) },
      ]}
    >
      <View style={styles.face}>
        {photoUrl && <Image source={{ uri: photoUrl }} style={styles.fill} />}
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
          <Text
            variant="numeral"
            size={width > 80 ? 'md' : 'count'}
            color="onFill"
            style={styles.number}
          >
            {number}
          </Text>
        ) : null}
        <Text
          variant="display"
          size={width > 80 ? 'sm' : 'xs'}
          color="onFill"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.name}
        >
          {surname}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  foil: { padding: FOIL, borderRadius: radius.box },
  face: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radius.box,
    backgroundColor: colors.card.face,
  },
  fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: STRIPE },
  number: { position: 'absolute', right: spacing.tight, top: spacing['2xs'] },
  name: {
    position: 'absolute',
    left: spacing.snug - spacing['2xs'],
    right: spacing.tight,
    bottom: spacing.tight,
  },
}));
