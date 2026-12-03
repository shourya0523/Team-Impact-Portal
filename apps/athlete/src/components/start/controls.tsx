import { useState, type ReactNode } from 'react';
import {
  Pressable,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import {
  GlassPanel,
  Icon,
  LitBorder,
  makeStyles,
  Text,
  typeStyle,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * Form pieces for the "Get started" flow (mock-up `field`, `tile_radio`, `panel`). The field keeps
 * the theme's field border (3:1 against the ground) and adds the mock-up's ok and error edges.
 */

const FIELD = layout.buttonHeight.md;
const TILE = 76;

export function Field({
  label,
  state,
  right,
  editable = true,
  style,
  ...rest
}: Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  label: string;
  /** `ok`: green edge (a code that was found); `error`: the attention edge. */
  state?: 'ok' | 'error';
  /** A glyph at the end of the field (calendar, lock). */
  right?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.wrap, style]}>
      <Text variant="small" weight="semibold">
        {label}
      </Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={theme.field.placeholder}
          editable={editable}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[
            styles.field,
            right && styles.withRight,
            state === 'ok' && { borderColor: theme.stage.good },
            state === 'error' && { borderColor: theme.attention.text },
            focused && styles.focused,
          ]}
        />
        {right && (
          <View pointerEvents="none" style={styles.right}>
            <Icon name={right} size={20} color={theme.text.muted} />
          </View>
        )}
      </View>
    </View>
  );
}

/** A big tile radio (mock-up `tile_radio`): class year, parent or guardian. Inverts when chosen. */
export function TileRadio({
  label,
  on,
  onPress,
  small,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  /** A word rather than a year: a smaller numeral. */
  small?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tile, on && styles.tileOn, pressed && styles.pressed]}
    >
      <Text
        variant="numeral"
        size={small ? 'count' : 'md'}
        accessibilityRole="none"
        style={on ? { color: theme.ground } : null}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** A row of tile radios. */
export function TileGroup({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.tiles}>
      {children}
    </View>
  );
}

/**
 * A panel in the gutter (mock-up `panel`): glass, or `lit` for the one that matters on the screen
 * (teen terms, the invite, the code that was found).
 */
export function Panel({
  children,
  lit,
  style,
}: {
  children: ReactNode;
  lit?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  if (lit)
    return (
      <LitBorder style={[styles.gutter, style]} contentStyle={styles.panel}>
        {children}
      </LitBorder>
    );
  return <GlassPanel style={[styles.gutter, styles.panel, style]}>{children}</GlassPanel>;
}

/** A panel's label: muted for what's in it, the accent for what you must do. */
export function PanelLabel({ children, color }: { children: string; color?: string }) {
  const theme = useTheme();
  return (
    <Text variant="eyebrow" style={{ color: color ?? theme.text.muted }}>
      {children}
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { gap: spacing.tight },
  field: {
    ...typeStyle(typography.body, 'medium'),
    lineHeight: undefined,
    height: FIELD,
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
    color: t.text.primary,
  },
  withRight: { paddingRight: spacing['2xl'] },
  focused: {
    outlineColor: t.text.primary,
    outlineWidth: 2,
    outlineOffset: 1,
    borderColor: t.text.primary,
  },
  right: {
    position: 'absolute',
    right: spacing.snug + spacing['2xs'],
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  tiles: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md },
  tile: {
    flex: 1,
    height: TILE,
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileOn: { backgroundColor: t.text.primary, borderColor: t.text.primary },
  pressed: { opacity: 0.85 },
  gutter: { marginHorizontal: spacing.md },
  panel: { padding: spacing.md, gap: spacing.sm + spacing['2xs'] },
}));
