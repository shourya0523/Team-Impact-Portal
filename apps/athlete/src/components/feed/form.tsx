import { Pressable, View } from 'react-native';
import type { Community } from '@team-impact/contracts';
import { layout, press, radius, spacing, typography } from '@team-impact/ui-tokens';
import { KIND_LABEL } from '@/components/format';
import {
  Icon,
  Input,
  makeStyles,
  Text,
  typeStyle,
  useReducedMotion,
  useTheme,
  type IconName,
  type InputProps,
} from '@/ui';

/** Form pieces for compose, new event and the report sheet (mock-up `picks`, `field`, `btn danger`). */

const isPrivate = (x: Community) =>
  x.kind === 'team' || ((x.kind === 'interest' || x.kind === 'medical') && x.private);

/** Who sees what's shared in `x`, with the audience picked out ("Only *your team* see this."). */
const seenBy = (x: Community): [string, string, string] => {
  if (x.kind === 'team') return ['Only ', 'your team and its families', ' see this.'];
  if (x.kind === 'team_impact') return ['', 'Everyone on Team Impact', ' sees this.'];
  if (isPrivate(x))
    return [
      'Only ',
      `members of this private ${KIND_LABEL[x.kind].toLowerCase()} community`,
      ' see this.',
    ];
  return ['', `Members of ${x.name}`, ' see this.'];
};

/** One choice in the picker: white when chosen, a lock on team and private communities. */
function PickChip({
  label,
  locked,
  selected,
  onPress,
}: {
  label: string;
  locked: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const fg = selected ? theme.ground : theme.text.primary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={locked ? `${label}, private` : label}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : styles.chipOff,
        pressed && !selected && { backgroundColor: theme.tint.pressed },
      ]}
    >
      {locked && <Icon name="lock" size={16} strokeWidth={2.4} color={fg} />}
      <Text variant="label" style={{ color: fg }}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Where a post or event goes (mock-up "WHERE"): the eyebrow, one chip per community you may share
 * in, and who will see it once one is chosen.
 */
export function WherePicker({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Community[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const styles = useStyles();
  const chosen = options.find((x) => x.id === value);
  const [lead, who, tail] = chosen ? seenBy(chosen) : ['', '', ''];
  return (
    <View style={styles.picker}>
      <Text variant="eyebrow" color="secondary">
        {label}
      </Text>
      {options.length ? (
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
          {options.map((x) => (
            <PickChip
              key={x.id}
              label={x.kind === 'team_impact' ? 'Team Impact' : x.name}
              locked={isPrivate(x)}
              selected={x.id === value}
              onPress={() => onChange(x.id)}
            />
          ))}
        </View>
      ) : (
        <Text variant="small" color="secondary">
          Join a community first, then you can share there.
        </Text>
      )}
      {chosen && (
        <Text variant="small" color="muted">
          {lead}
          <Text variant="small" weight="semibold">
            {who}
          </Text>
          {tail}
        </Text>
      )}
    </View>
  );
}

/** A text field with a quiet icon at its trailing edge (photo, date, place). */
export function IconField({ icon, ...props }: InputProps & { icon: IconName }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View>
      <Input {...props} />
      <View pointerEvents="none" style={styles.fieldIcon}>
        <Icon name={icon} size={20} color={theme.text.muted} />
      </View>
    </View>
  );
}

/** A destructive action (mock-up `btn danger`): attention text on its pale tint, in both themes. */
export function DangerButton({
  label,
  icon,
  onPress,
  disabled,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.danger,
        pressed && styles.dangerPressed,
        pressed && !reduced && styles.scaled,
        disabled && { opacity: theme.disabledOpacity },
      ]}
    >
      {icon && <Icon name={icon} size={20} color={theme.attention.text} />}
      <Text style={[typeStyle(typography.button), { color: theme.attention.text }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  picker: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: layout.chipHeight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
  },
  chipOn: { backgroundColor: t.text.primary, borderColor: t.text.primary },
  chipOff: { borderColor: t.stage.panelEdge },
  fieldIcon: {
    position: 'absolute',
    right: spacing.snug + spacing['2xs'],
    bottom: 0,
    height: layout.buttonHeight.md,
    justifyContent: 'center',
  },
  danger: {
    minHeight: layout.buttonHeight.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.attention.text,
    backgroundColor: t.attention.tint,
  },
  dangerPressed: { opacity: 0.85 },
  scaled: { transform: [{ scale: press.scale }] },
}));
