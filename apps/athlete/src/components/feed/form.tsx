import { View } from 'react-native';
import type { Community } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { Chip } from '@/components/ui';
import { makeStyles, Text } from '@/ui';

/** The community picker for compose and new event (mock-up `picks`). */

/** Team communities are members only; every other community is open. */
const isPrivate = (x: Community) => x.kind === 'team';

/** Who sees what's shared in `x`, with the audience picked out ("Only *your team* see this."). */
const seenBy = (x: Community): [string, string, string] => {
  if (x.kind === 'team') return ['Only ', 'your team and its families', ' see this.'];
  if (x.kind === 'team_impact') return ['', 'Everyone on Team Impact', ' sees this.'];
  return ['', `Members of ${x.name}`, ' see this.'];
};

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
            <Chip
              key={x.id}
              radio
              label={x.kind === 'team_impact' ? 'Team Impact' : x.name}
              icon={isPrivate(x) ? 'lock' : undefined}
              accessibilityLabel={isPrivate(x) ? `${x.name}, members only` : undefined}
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

const useStyles = makeStyles(() => ({
  picker: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
}));
