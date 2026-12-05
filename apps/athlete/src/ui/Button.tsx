import { useEffect } from 'react';
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  alpha,
  colors,
  duration,
  layout,
  press,
  radius,
  spacing,
  typography,
} from '@team-impact/ui-tokens';
import { haptics } from './haptics';
import { Icon, type IconName } from './Icon';
import { makeStyles, panel, useTheme } from './theme';
import { Text, typeStyle } from './Text';
import { useReducedMotion } from './useReducedMotion';

export type ButtonVariant =
  /** Filled action red: the one main action on a screen. */
  | 'primary'
  /** Light glass with a hairline: everything else. */
  | 'secondary'
  /** No surface: a quiet action in a row. */
  | 'ghost'
  /** Destructive (Remove, Block, Delete for good): attention lettering on its pale tint. */
  | 'danger';

export type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  /** sm = 44 (in cards and rows), md = 52, lg = 56. */
  size?: keyof typeof layout.buttonHeight;
  /** Optional leading icon, drawn in the label colour. */
  icon?: IconName;
  /** Grow to fill the row (for side-by-side buttons). */
  stretch?: boolean;
};

const SHEEN_WIDTH = spacing['3xl'];
const SHEEN_TRAVEL = 480;

/** A band of light that crosses a primary button now and then. Transform only, UI thread. */
function Sheen() {
  const x = useSharedValue(0);
  useEffect(() => {
    x.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 0 }),
        withDelay(duration.sheen * 0.7, withTiming(1, { duration: duration.sheen * 0.3 })),
      ),
      -1,
    );
    return () => cancelAnimation(x);
  }, [x]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: -SHEEN_WIDTH + x.value * SHEEN_TRAVEL }, { skewX: '-20deg' }],
  }));
  return <Animated.View style={[sheen.band, style]} />;
}

const sheen = StyleSheet.create({
  band: {
    pointerEvents: 'none',
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: SHEEN_WIDTH,
    backgroundColor: alpha(colors.white, 0.16),
  },
});

/** States: default, pressed (scales down a touch), disabled. Labels are the display face at 18. */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  icon,
  stretch,
  disabled,
  onPressIn,
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const styles = useStyles();
  const reduced = useReducedMotion();
  const primary = variant === 'primary';
  const fg = primary
    ? colors.white
    : variant === 'danger'
      ? theme.attention.text
      : theme.text.primary;
  const type = typeStyle(size === 'sm' ? typography.buttonSm : typography.button);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      {...rest}
      // The press is felt as well as seen: a light tap the moment a finger lands.
      onPressIn={(e) => {
        haptics.tap();
        onPressIn?.(e);
      }}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        {
          minHeight: layout.buttonHeight[size],
          paddingHorizontal: size === 'sm' ? spacing.md : spacing.lg,
        },
        pressed &&
          (primary
            ? styles.primaryPressed
            : variant === 'danger'
              ? styles.dangerPressed
              : styles.pressed),
        pressed && !reduced && styles.scaled,
        stretch && styles.stretch,
        disabled && { opacity: theme.disabledOpacity },
      ]}
    >
      {primary && !disabled && !reduced && <Sheen />}
      <View style={styles.row}>
        {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} color={fg} />}
        <Text style={[type, { color: fg }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  base: {
    minWidth: layout.minTouchTarget,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Mock-up `btn`: a lit top edge and a soft glow in its own colour under the filled action.
  primary: {
    backgroundColor: colors.action,
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: alpha(colors.white, 0.28), inset: true },
      { offsetX: 0, offsetY: spacing.sm, blurRadius: spacing.lg, color: alpha(colors.action, 0.3) },
    ],
  },
  primaryPressed: { backgroundColor: colors.actionPressed },
  secondary: panel(t),
  ghost: {},
  danger: {
    backgroundColor: t.attention.tint,
    borderWidth: 1,
    borderColor: t.attention.tintBorder,
    boxShadow: [
      { offsetX: 0, offsetY: 1, blurRadius: 0, color: t.stage.panelHighlight, inset: true },
    ],
  },
  pressed: { backgroundColor: t.tint.pressed },
  dangerPressed: { opacity: 0.85 },
  scaled: { transform: [{ scale: press.scale }] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stretch: { alignSelf: 'stretch', flexGrow: 1, flexBasis: 0 },
}));
