import { Pressable, View } from 'react-native';
import { colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { ApiRequestError } from '@/api';
import { Icon, Text, makeStyles } from '@/ui';

/** Composites for sign-up, joining by QR and accepting a coach invite (mock-up `check`, `radio`). */

const BOX = 28;
const RADIO = 26;
const RADIO_DOT = 12;

/** A labelled checkbox (mock-up `check`): the whole row is the control; checked is action red. */
export function CheckRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked && <Icon name="check" size={18} color={colors.white} strokeWidth={3} />}
      </View>
      <Text style={styles.grow}>{label}</Text>
    </Pressable>
  );
}

/** One choice in a single-select list (mock-up `radio`): a card with a radio on the right. */
export function OptionRow({
  label,
  note,
  selected,
  onPress,
}: {
  label: string;
  note?: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={note ? `${label}. ${note}` : label}
      style={({ pressed }) => [
        styles.option,
        selected && styles.optionOn,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold">
          {label}
        </Text>
        {note && (
          <Text variant="small" weight="medium" color="muted">
            {note}
          </Text>
        )}
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected && <View style={styles.radioDot} />}
      </View>
    </Pressable>
  );
}

/** The API's message, with field messages from a validation error (they say what to fix). */
export const errorMessage = (e: unknown): string => {
  if (e instanceof ApiRequestError) {
    const issues = e.body.error.issues?.map((i) => i.message) ?? [];
    return issues.length ? issues.join(' ') : e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
};

/** `YYYY-MM-DD` from what people type: digits only, dashes added as they go. */
export const formatDateInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join('-');
};

export const isCompleteDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  pressed: { opacity: 0.85 },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.snug,
    minHeight: layout.minTouchTarget,
    paddingVertical: spacing.sm + spacing['2xs'],
  },
  box: {
    width: BOX,
    height: BOX,
    borderRadius: radius.control,
    borderWidth: 2,
    borderColor: t.field.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.action, borderColor: colors.action },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug + spacing['2xs'],
    minHeight: layout.minTouchTarget,
    paddingVertical: spacing.snug + spacing['2xs'],
    paddingHorizontal: spacing.md,
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    backgroundColor: t.stage.tile,
  },
  // One pixel more border, one less padding: the selected card doesn't grow.
  optionOn: {
    borderWidth: 2,
    borderColor: t.text.primary,
    paddingVertical: spacing.snug + spacing['2xs'] - 1,
    paddingHorizontal: spacing.md - 1,
  },
  radio: {
    width: RADIO,
    height: RADIO,
    borderRadius: RADIO / 2,
    borderWidth: 2,
    borderColor: t.text.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: t.text.primary },
  radioDot: {
    width: RADIO_DOT,
    height: RADIO_DOT,
    borderRadius: RADIO_DOT / 2,
    backgroundColor: t.text.primary,
  },
}));
