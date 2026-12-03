import { Pressable, View, type ViewProps } from 'react-native';
import { colors, radius, spacing } from '@team-impact/ui-tokens';
import { LitEdge } from './LitEdge';
import { makeStyles, reading } from './theme';

export type CardProps = ViewProps & {
  /** `plain` is the dark-glass reading surface; `dark` is the Impact Card base, dark in both themes. */
  variant?: 'plain' | 'dark';
  /** Hero surfaces only: a lit top edge in this colour (a team colour, or the action red). */
  lit?: string | true;
  /** Makes the whole card a button. Don't nest other buttons inside one. */
  onPress?: () => void;
  /** Accessibility label when the card is a button. */
  label?: string;
};

export function Card({
  variant = 'plain',
  lit,
  style,
  onPress,
  label,
  children,
  ...rest
}: CardProps) {
  const styles = useStyles();
  const base = [styles.base, variant === 'dark' ? styles.dark : styles.plain, style];
  const inner = (
    <>
      {lit && (
        <View style={styles.lit}>
          <LitEdge color={lit === true ? undefined : lit} />
        </View>
      )}
      {children}
    </>
  );
  if (!onPress)
    return (
      <View {...rest} style={base}>
        {inner}
      </View>
    );
  return (
    <Pressable
      {...rest}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [base, pressed && styles.pressed]}
    >
      {inner}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: { padding: spacing.md, gap: spacing.sm, borderRadius: radius.box, overflow: 'hidden' },
  plain: reading(t),
  dark: { backgroundColor: colors.card.surface },
  lit: { position: 'absolute', top: 0, left: 0, right: 0 },
  pressed: { backgroundColor: t.tint.pressed },
}));
