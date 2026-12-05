import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * The app's haptic vocabulary, so every screen feels the same. Light for taps, a tick for
 * selection, Medium for commitments, Heavy only when something lands, notifications for outcomes.
 * Android uses its own haptic constants (no Vibrator, no VIBRATE permission); web does nothing.
 * Haptics aren't motion, so they still play under reduced motion; the OS setting turns them off.
 */
type Moment = keyof typeof IOS;

const { ImpactFeedbackStyle: Impact, NotificationFeedbackType: Note, AndroidHaptics: A } = Haptics;

const IOS = {
  /** Any button pressed in. */
  tap: () => Haptics.impactAsync(Impact.Light),
  /** A softer tap: the ripple after a landing. */
  soft: () => Haptics.impactAsync(Impact.Soft),
  /** A switch, segment or tab changed. */
  select: () => Haptics.selectionAsync(),
  /** Something committed: a ticket torn, a share sent off. */
  commit: () => Haptics.impactAsync(Impact.Medium),
  /** Something landed: the card settling on its stage. */
  land: () => Haptics.impactAsync(Impact.Heavy),
  success: () => Haptics.notificationAsync(Note.Success),
  warning: () => Haptics.notificationAsync(Note.Warning),
  error: () => Haptics.notificationAsync(Note.Error),
};

const ANDROID: Record<Moment, Haptics.AndroidHaptics> = {
  tap: A.Virtual_Key,
  soft: A.Segment_Frequent_Tick,
  select: A.Segment_Tick,
  commit: A.Context_Click,
  land: A.Long_Press,
  success: A.Confirm,
  warning: A.Reject,
  error: A.Reject,
};

const play = (moment: Moment) => {
  if (Platform.OS === 'web') return;
  const run =
    Platform.OS === 'android'
      ? () => Haptics.performAndroidHapticsAsync(ANDROID[moment])
      : IOS[moment];
  // A missing Taptic Engine, low power mode or an old OS just means no buzz.
  void run().catch(() => undefined);
};

/** Plays `moment` after `ms`; the returned function cancels it if the screen goes away first. */
const later = (moment: Moment, ms: number) => {
  const id = setTimeout(() => play(moment), ms);
  return () => clearTimeout(id);
};

export const haptics = {
  tap: () => play('tap'),
  soft: () => play('soft'),
  select: () => play('select'),
  commit: () => play('commit'),
  land: () => play('land'),
  success: () => play('success'),
  warning: () => play('warning'),
  error: () => play('error'),
  /**
   * The card landing on its stage after the reveal spin: one impact, then a ripple that dies away.
   * Returns a cancel function for any taps still waiting.
   */
  splash: (): (() => void) => {
    // A stone in water: one heavy hit, then ripples that get softer and further apart, all done
    // within the ~860ms glow flare. Gaps stay over 50ms so the Taptic Engine keeps them apart.
    play('land');
    const ripples = [later('commit', 70), later('tap', 160), later('soft', 290)];
    return () => ripples.forEach((cancel) => cancel());
  },
};
