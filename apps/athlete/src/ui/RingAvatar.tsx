import { Image, View } from 'react-native';
import { useImageSource } from '@/hooks/useImageSource';
import { layout, typography } from '@team-impact/ui-tokens';
import { makeStyles, useStage, useTheme } from './theme';
import { Text } from './Text';

const SIZE = layout.app.byline;
const RING = 2;

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

type NumeralSize = keyof typeof typography.numeral;
/** Jersey sizes initials may take, smallest first. */
const STEPS: NumeralSize[] = ['sm', 'xs', 'count', 'md', 'ticket'];
/** The mock-up's crest sets its initials at about a third of its width (`size * 0.32`). */
const INITIALS_SHARE = 0.32;

/** The jersey numeral nearest the mock-up's size for a crest this wide. */
const initialsSize = (size: number): NumeralSize => {
  const want = size * INITIALS_SHARE;
  return STEPS.reduce((best, s) =>
    Math.abs(typography.numeral[s].fontSize - want) <
    Math.abs(typography.numeral[best].fontSize - want)
      ? s
      : best,
  );
};

/**
 * Every round person or team mark (mock-up byline avatar and `crest`): a disc with a ring and the
 * initials in the jersey face, scaled to its size, or the photo. `lead` rings it in the accent
 * (coach, staff, the person a page is about); `solid` fills it with the ink (a team on a banner).
 */
export function RingAvatar({
  name,
  uri,
  lead,
  solid,
  initials,
  decorative,
  size = SIZE,
}: {
  /** Read out, and the source of the initials. */
  name: string;
  uri?: string | null;
  lead?: boolean;
  solid?: boolean;
  /** Letters to show instead of the name's initials ("M", "TW"). */
  initials?: string;
  /** Beside the name it stands for: hidden from screen readers, which read the name once. */
  decorative?: boolean;
  size?: number;
}) {
  const styles = useStyles();
  const stage = useStage();
  const theme = useTheme();
  // Child photos are this API's files: loaded without the session on the image request.
  const { source, onError } = useImageSource(uri);
  return (
    <View
      aria-hidden={decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : name}
      style={[
        styles.ring,
        { width: size, height: size, borderRadius: size / 2 },
        lead && { borderColor: stage.accent },
        solid && styles.solid,
      ]}
    >
      {source ? (
        <Image
          source={{ uri: source.uri, width: size, height: size }}
          onError={onError}
          style={{ width: size - RING * 2, height: size - RING * 2, borderRadius: size / 2 }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text
          variant="numeral"
          size={initialsSize(size)}
          accessibilityElementsHidden
          importantForAccessibility="no"
          style={solid ? { color: theme.ground } : null}
        >
          {initials ?? initialsOf(name)}
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ring: {
    flexShrink: 0,
    borderWidth: RING,
    borderColor: t.stage.avatarRing,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  solid: { backgroundColor: t.text.primary, borderColor: t.text.primary },
}));
