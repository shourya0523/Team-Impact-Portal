import { Image, View } from 'react-native';
import { layout } from '@team-impact/ui-tokens';
import { makeStyles, useStage } from './theme';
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

/**
 * The mock-up's byline and top-bar avatar: a dark disc with a ring and the initials in the jersey
 * face (or the photo). `lead` rings it in the accent (coach, staff); otherwise a quiet hairline.
 */
export function RingAvatar({
  name,
  uri,
  lead,
  size = SIZE,
}: {
  name: string;
  uri?: string | null;
  lead?: boolean;
  size?: number;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.ring,
        { width: size, height: size, borderRadius: size / 2 },
        lead && { borderColor: stage.accent },
      ]}
    >
      {uri ? (
        <Image
          source={{ uri, width: size, height: size }}
          style={{ width: size - RING * 2, height: size - RING * 2, borderRadius: size / 2 }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text
          variant="numeral"
          size="sm"
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {initialsOf(name)}
        </Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ring: {
    borderWidth: RING,
    borderColor: t.stage.avatarRing,
    backgroundColor: t.stage.tile,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
}));
