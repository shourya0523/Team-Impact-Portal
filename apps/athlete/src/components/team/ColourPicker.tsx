import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, View, type GestureResponderEvent } from 'react-native';
import { colors, isReadableTeamColor, radius, spacing } from '@team-impact/ui-tokens';
import { gradient, Icon, makeStyles, Text, useTheme } from '@/ui';
import {
  hexToHsl,
  hslToHex,
  hueSweep,
  lightnessTrack,
  strengthTrack,
  SWATCHES,
  type Hsl,
} from './colour';

/** The hue box (mock-up `colourwheel`, 196) and the disc in its middle. */
const BOX = 196;
const DISC = BOX - spacing['3xl'];
const CHIP = 52;
const KNOB = 30;
const TRACK = 28;
const SWATCH = 46;
/** The knob rides this far in from the box's edge. */
const RIM = (BOX - DISC) / 4 + spacing['2xs'];

/** Where a touch landed inside a view, from page coordinates (stable while dragging over children). */
function useTrack(onMove: (x: number, y: number, w: number, h: number) => void) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const at = (e: GestureResponderEvent) => {
    const { x, y, w, h } = origin.current;
    onMove(e.nativeEvent.pageX - x, e.nativeEvent.pageY - y, w, h);
  };
  return {
    ref,
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      ref.current?.measure((_x, _y, w, h, px, py) => {
        origin.current = { x: px, y: py, w, h };
        onMove(pageX - px, pageY - py, w, h);
      });
    },
    onResponderMove: at,
  };
}

function Slider({
  label,
  value,
  track,
  knob,
  onChange,
}: {
  label: string;
  /** 0..1 */
  value: number;
  track: string;
  knob: string;
  onChange: (v: number) => void;
}) {
  const styles = useStyles();
  const pct = Math.round(value * 100);
  const handlers = useTrack((x, _y, w) => w > 0 && onChange(Math.min(1, Math.max(0, x / w))));
  return (
    <View style={styles.slider}>
      <Text variant="small" weight="semibold">
        {label}
      </Text>
      <View
        {...handlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: pct, text: `${pct} percent` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(
            Math.min(
              1,
              Math.max(0, value + (e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05)),
            ),
          )
        }
        style={[styles.track, gradient(track)]}
      >
        <View
          pointerEvents="none"
          style={[styles.knob, styles.trackKnob, { left: `${pct}%`, backgroundColor: knob }]}
        />
      </View>
    </View>
  );
}

/**
 * The team colour picker (mock-up HfTeamEdit): a hue box with the current colour and its hex in a
 * dark disc, lightness and strength sliders, whether text reads on it, and preset swatches. Empty
 * `value` means Team IMPACT navy; the hex field and the navy button stay on the screen.
 */
export function ColourPicker({
  value,
  fallback,
  onChange,
}: {
  /** The typed "#RRGGBB", or '' for none. */
  value: string;
  /** Shown while nothing (or nothing valid) is typed: the colour the team gets. */
  fallback: string;
  onChange: (hex: string) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const current = (value && hexToHsl(value)) || hexToHsl(fallback) || { h: 0, s: 0, l: 0.3 };
  // Hue and strength survive a trip through black, white or grey (where hex loses them).
  const [memo, setMemo] = useState<Hsl>(current);
  const hsl: Hsl = {
    h: current.s > 0.02 && current.l > 0.02 && current.l < 0.98 ? current.h : memo.h,
    s: current.l > 0.02 && current.l < 0.98 ? current.s : memo.s,
    l: current.l,
  };
  const hex = hslToHex(hsl);
  const set = (next: Hsl) => {
    setMemo(next);
    onChange(hslToHex(next));
  };
  const readable = isReadableTeamColor(hex);
  const angle = (hsl.h * Math.PI) / 180;
  const r = BOX / 2 - RIM;
  const box = useTrack((x, y, w, h) => {
    if (!w || !h) return;
    const deg = (Math.atan2(x - w / 2, -(y - h / 2)) * 180) / Math.PI;
    set({ ...hsl, h: (deg + 360) % 360 });
  });

  return (
    <View style={styles.wrap}>
      <View style={styles.pickRow}>
        <View
          {...box}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Hue"
          accessibilityValue={{
            min: 0,
            max: 360,
            now: Math.round(hsl.h),
            text: `${Math.round(hsl.h)} degrees`,
          }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            set({
              ...hsl,
              h: (hsl.h + (e.nativeEvent.actionName === 'increment' ? 15 : 345)) % 360,
            })
          }
          style={[styles.box, gradient(hueSweep(Platform.OS === 'web'))]}
        >
          <View pointerEvents="none" style={styles.disc}>
            <View style={[styles.chip, { backgroundColor: hex }]} />
            <Text variant="numeral" size="xs" style={styles.onDisc}>
              {hex}
            </Text>
          </View>
          <View
            pointerEvents="none"
            style={[
              styles.knob,
              {
                left: BOX / 2 + r * Math.sin(angle) - KNOB / 2,
                top: BOX / 2 - r * Math.cos(angle) - KNOB / 2,
                backgroundColor: hslToHex({ h: hsl.h, s: 0.9, l: 0.55 }),
              },
            ]}
          />
        </View>
        <View style={styles.sliders}>
          <Slider
            label="Lightness"
            value={hsl.l}
            track={lightnessTrack(hsl)}
            knob={hex}
            onChange={(l) => set({ ...hsl, l })}
          />
          <Slider
            label="Strength"
            value={hsl.s}
            track={strengthTrack(hsl)}
            knob={hex}
            onChange={(s) => set({ ...hsl, s })}
          />
          <View style={styles.reads} accessibilityLiveRegion="polite">
            <Icon
              name={readable ? 'check' : 'warn'}
              size={18}
              strokeWidth={2.6}
              color={readable ? theme.stage.good : theme.attention.text}
            />
            <Text variant="small" weight="semibold" style={styles.grow}>
              {readable ? 'Text reads on this colour' : 'Text can’t be read on this colour'}
            </Text>
          </View>
        </View>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Team colour" style={styles.swatches}>
        {SWATCHES.map((c) => {
          const on = value.toUpperCase() === c;
          return (
            <Pressable
              key={c}
              onPress={() => {
                const next = hexToHsl(c);
                if (next) setMemo(next);
                onChange(c);
              }}
              accessibilityRole="radio"
              accessibilityLabel={`Colour ${c}`}
              accessibilityState={{ checked: on }}
              style={[styles.swatch, { backgroundColor: c }, on && styles.swatchOn]}
            />
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  wrap: { gap: spacing.md + spacing['2xs'] },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  box: {
    width: BOX,
    height: BOX,
    borderRadius: radius.box,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    backgroundColor: colors.card.surface,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  chip: {
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP / 2,
    borderWidth: 2,
    borderColor: t.stage.avatarRing,
  },
  // The disc is the card's dark face in both themes, so its label is white in both.
  onDisc: { color: colors.white },
  knob: {
    position: 'absolute',
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 4,
    borderColor: colors.white,
    boxShadow: [
      { offsetX: 0, offsetY: spacing['2xs'], blurRadius: spacing.sm, color: t.shadow.card },
    ],
  },
  sliders: { flex: 1, gap: spacing.md },
  slider: { gap: spacing.tight },
  track: {
    height: TRACK,
    borderRadius: radius.tag,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    justifyContent: 'center',
  },
  trackKnob: { marginLeft: -KNOB / 2 },
  reads: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.snug },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: SWATCH / 2,
    borderWidth: 3,
    borderColor: t.stage.panelEdge,
  },
  swatchOn: { borderColor: t.text.primary },
}));
