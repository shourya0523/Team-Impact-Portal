import { useState, type ReactNode } from 'react';
import {
  Pressable,
  View,
  type AccessibilityRole,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { alpha, layout, radius } from '@team-impact/ui-tokens';
import { gradient, LIGHT_REST, makeStyles, useScrollLight, useStage } from './theme';
import { useReducedMotion } from './useReducedMotion';

/** The hot spot's radius (mock-up: `radial-gradient(260px circle at var(--gx) 0%, …)`). */
const SPOT = 260;

export type LitBorderProps = {
  children: ReactNode;
  /** Outer box: margins, width. */
  style?: StyleProp<ViewStyle>;
  /** Inner box (inside the ring): padding, direction, gap. */
  contentStyle?: StyleProp<ViewStyle>;
  /** Inner fill. Defaults to the stage's lit fill (dark glass that lets the edge light bleed in). */
  fill?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
};

/**
 * A surface with a lit border (mock-up LITBORDER: tickets, the lit panel, the announcement): a
 * 1.5px ring whose hot spot (accent, then the team light) sits on the top edge where the stage
 * light is, and slides with it as the screen scrolls (one shared value, transform only).
 */
export function LitBorder({
  children,
  style,
  contentStyle,
  fill,
  onPress,
  accessibilityLabel,
  accessibilityRole,
}: LitBorderProps) {
  const styles = useStyles();
  const stage = useStage();
  const light = useScrollLight();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const spot = useAnimatedStyle(() => ({
    transform: [{ translateX: (reduced ? LIGHT_REST : light.value) * width - SPOT }],
  }));
  const ring = (
    <>
      {width > 0 && (
        <Animated.View
          style={[
            styles.spot,
            gradient(
              `radial-gradient(closest-side, ${stage.accent} 0%, ${stage.light} 40%, ${alpha(stage.light, 0)} 75%)`,
            ),
            spot,
          ]}
        />
      )}
      <View style={[styles.content, fill ? { backgroundColor: fill } : null, contentStyle]}>
        {children}
      </View>
    </>
  );
  const onLayout = (e: { nativeEvent: { layout: { width: number } } }) =>
    setWidth(e.nativeEvent.layout.width);
  if (onPress)
    return (
      <Pressable
        onPress={onPress}
        onLayout={onLayout}
        accessibilityRole={accessibilityRole ?? 'button'}
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [styles.ring, style, pressed && styles.pressed]}
      >
        {ring}
      </Pressable>
    );
  return (
    <View
      onLayout={onLayout}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={[styles.ring, style]}
    >
      {ring}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  ring: {
    padding: layout.litBorder,
    borderRadius: radius.box,
    backgroundColor: t.stage.litRest,
    overflow: 'hidden',
  },
  spot: {
    position: 'absolute',
    top: -SPOT,
    left: 0,
    width: SPOT * 2,
    height: SPOT * 2,
  },
  content: {
    flexGrow: 1,
    borderRadius: radius.box - layout.litBorder,
    backgroundColor: t.stage.litFill,
    overflow: 'hidden',
  },
  pressed: { opacity: 0.9 },
}));
