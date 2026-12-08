import { Image, View } from 'react-native';
import { useImageSource } from '@/hooks/useImageSource';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alpha, colors, spacing } from '@team-impact/ui-tokens';
import { gradient, LitEdge, makeStyles, Pill, Text, useTheme } from '@/ui';
import { AccentTitle } from '@/components/stage';

/** The Me photo's height in the mock-up (below the status bar). */
const PHOTO_HEIGHT = 320;
const LIT_LINE = 3;

/**
 * The Me tab's header (mock-up HfMe): identity sits on the photo itself, full bleed. The role pill,
 * the name in the big display face with the surname in the accent, and the team line, over a dark
 * gradient, with the lit line along the bottom. The photo is the athlete's card photo; without
 * one the stage light shows through and the lettering follows the theme.
 */
export function MeHeader({
  firstName,
  lastName,
  role,
  line,
  photoUrl,
}: {
  firstName: string;
  lastName: string;
  role: string;
  /** "Tufts Women's Soccer · Class of 2027"; left out when there's nothing to say. */
  line?: string;
  photoUrl?: string | null;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { source: photo, onError: onPhotoError } = useImageSource(photoUrl);
  const onPhoto = !!photo;
  return (
    <View style={[styles.header, { height: PHOTO_HEIGHT + insets.top }]}>
      {photo && (
        <>
          <Image
            source={photo}
            onError={onPhotoError}
            style={styles.fill}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
          <View
            style={[
              styles.fill,
              gradient(
                `linear-gradient(180deg, ${alpha(colors.black, 0.25)} 0%, ${alpha(colors.black, 0)} 30%, ${alpha(colors.black, 0.92)} 100%)`,
              ),
            ]}
          />
        </>
      )}
      {!photo && (
        // No photo: a soft fade into the ground under the name, so the lettering sits on the stage.
        <View
          style={[
            styles.fill,
            gradient(
              `linear-gradient(180deg, ${alpha(theme.ground, 0)} 40%, ${alpha(theme.ground, 0.6)} 100%)`,
            ),
          ]}
        />
      )}
      <View style={styles.identity}>
        <Pill label={role} tone="attention" onFill={onPhoto} />
        <AccentTitle
          title={`${firstName} ${lastName}`}
          accent={lastName}
          size="xxl"
          onFill={onPhoto}
          color={onPhoto ? colors.card.accent : undefined}
        />
        {line ? (
          <Text variant="label" weight="semibold" color={onPhoto ? 'onFill' : 'ink'}>
            {line}
          </Text>
        ) : null}
      </View>
      <View style={styles.edge}>
        <LitEdge height={LIT_LINE} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  header: { overflow: 'hidden', justifyContent: 'flex-end' },
  fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  identity: {
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md + spacing['2xs'],
  },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
}));
