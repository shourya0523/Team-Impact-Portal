import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { Icon } from './Icon';
import { LitEdge } from './LitEdge';
import { timing } from './motion';
import { Text } from './Text';
import { chrome, makeStyles, useStage } from './theme';
import { useReducedMotion } from './useReducedMotion';

export type SheetProps = {
  visible: boolean;
  title: string;
  /** The word of the title drawn in the accent ("Report this *post*"). */
  accent?: string;
  onClose: () => void;
  children: ReactNode;
};

/** How much of the screen the sheet may cover before its body scrolls. */
const MAX_HEIGHT = '92%';
const GRAB = { width: 44, height: 5 };

/**
 * Bottom sheet (mock-up `sheet`): an overlay, so it is glass with a lit top edge, a grab handle, the
 * title in the display face with one accent word and a close X beside it. Slides up and fades the
 * scrim; under reduced motion it only fades. The body scrolls when it is taller than the screen.
 */
export function Sheet({ visible, title, accent, onClose, children }: SheetProps) {
  const styles = useStyles();
  const stage = useStage();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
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

  const words = title.split(' ');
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
          <View style={styles.grab} />
          <View style={styles.head}>
            <Text variant="display" size="lg" style={styles.grow}>
              {words.map((w, i) => (
                <Text
                  key={`${i}-${w}`}
                  variant="display"
                  size="lg"
                  accessibilityRole="none"
                  style={
                    accent && w.toLowerCase() === accent.toLowerCase()
                      ? { color: stage.accent }
                      : null
                  }
                >
                  {i > 0 ? ' ' : ''}
                  {w}
                </Text>
              ))}
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Icon name="close" size={26} strokeWidth={2.2} />
            </Pressable>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={[styles.body, { paddingBottom: spacing.lg + insets.bottom }]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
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
    maxHeight: MAX_HEIGHT,
    borderTopLeftRadius: radius.box,
    borderTopRightRadius: radius.box,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: t.stage.panelEdge,
    overflow: 'hidden',
    paddingTop: spacing.sm + spacing['2xs'],
  },
  lit: { position: 'absolute', top: 0, left: 0, right: 0 },
  grab: {
    alignSelf: 'center',
    width: GRAB.width,
    height: GRAB.height,
    borderRadius: radius.tag,
    backgroundColor: t.stage.ring,
    marginBottom: spacing.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: spacing.md,
    paddingRight: spacing.sm,
  },
  grow: { flex: 1 },
  close: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, gap: spacing.snug },
}));
