import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { LitEdge } from './LitEdge';
import { timing } from './motion';
import { Text } from './Text';
import { chrome, makeStyles } from './theme';
import { useReducedMotion } from './useReducedMotion';

export type SheetProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Bottom sheet: an overlay, so it is glass with a lit top edge. Slides up and fades the scrim; under
 * reduced motion it only fades.
 */
export function Sheet({ visible, title, onClose, children }: SheetProps) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withTiming(1, timing.screen);
    } else {
      // The callback runs on the UI thread on native; hand the state change back to React.
      progress.value = withTiming(0, timing.small, (done) => {
        if (done) scheduleOnRN(setMounted, false);
      });
    }
  }, [visible, progress]);

  const scrim = useAnimatedStyle(() => ({ opacity: progress.value }));
  const panel = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduced ? 0 : (1 - progress.value) * spacing['3xl'] }],
  }));

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrim]} />
        </Pressable>
        <Animated.View accessibilityViewIsModal style={[styles.panel, panel]}>
          <View style={styles.lit}>
            <LitEdge />
          </View>
          <Text variant="display" size="sm">
            {title}
          </Text>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: t.scrim },
  panel: {
    ...chrome(t),
    alignSelf: 'center',
    width: '100%',
    maxWidth: layout.maxContentWidth,
    borderTopLeftRadius: radius.box,
    borderTopRightRadius: radius.box,
    borderWidth: 1,
    borderColor: t.glass.light.border,
    overflow: 'hidden',
    padding: spacing.lg,
    gap: spacing.md,
  },
  lit: { position: 'absolute', top: 0, left: 0, right: 0 },
}));
