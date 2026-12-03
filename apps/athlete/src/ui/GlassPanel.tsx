import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { radius } from '@team-impact/ui-tokens';
import { makeStyles, panel } from './theme';

/**
 * The glass panel (mock-up SURF): translucent fill, a hairline and a lit top edge, no blur, so it
 * is cheap inside lists. For a panel that catches the stage light on its edge, use `LitBorder`.
 */
export function GlassPanel({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return <View style={[styles.panel, style]}>{children}</View>;
}

const useStyles = makeStyles((t) => ({
  panel: { ...panel(t), borderRadius: radius.box, overflow: 'hidden' },
}));
