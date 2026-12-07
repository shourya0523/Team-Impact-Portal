import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  ageOn,
  MAX_CHILDREN_PER_REQUEST,
  type NewChild as NewChildInput,
} from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import {
  birthDateProblem,
  formatDateInput,
  isCompleteDate,
  parseNewChild,
} from '@/components/signup';
import { NAME_MAX } from '@/components/limits';
import { Field } from '@/components/start/controls';
import { Col, FlowSubtitle, Half } from '@/components/start/kit';
import { ErrorText, Info } from '@/components/ui';
import { Button, Icon, makeStyles, RingAvatar, Text } from '@/ui';

const INITIAL = 120;

/**
 * A parent adds their under-13 children to a join request (PRD §2), as the mock-up
 * HfRequestParent draws it: "Add your child", the Under 13 info pill, a row per child added and the
 * form for the next one. Children never log in: when the coach approves, each becomes a profile the
 * parent runs. The birth date only proves the age; the coach sees first name, last initial and age.
 */
export function ChildRows({
  value,
  onChange,
}: {
  value: NewChildInput[];
  onChange: (children: NewChildInput[]) => void;
}) {
  const styles = useStyles();
  const [firstName, setFirstName] = useState('');
  const [lastInitial, setLastInitial] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [error, setError] = useState<string | undefined>();
  const full = value.length >= MAX_CHILDREN_PER_REQUEST;

  const dateProblem = isCompleteDate(birthDate) ? birthDateProblem(birthDate) : null;
  const shownError = dateProblem ?? error;

  const add = () => {
    const parsed = parseNewChild({ firstName, lastInitial, birthDate });
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    onChange([...value, parsed.data]);
    setFirstName('');
    setLastInitial('');
    setBirthDate('');
    setError(undefined);
  };

  return (
    <View style={styles.wrap}>
      <FlowSubtitle text="Add your child" accent="child" />
      <Col>
        <Info label="Under 13?">
          They don’t get an account. Add them here and they join the team with you when the coach
          approves. You run their profile.
        </Info>
      </Col>

      {value.map((c, i) => (
        <View key={`${c.firstName}-${i}`} style={styles.child}>
          <RingAvatar
            decorative
            name={c.firstName}
            initials={c.firstName.slice(0, 1).toUpperCase()}
            size={layout.avatar.md}
          />
          <View style={styles.grow}>
            <Text variant="lead" weight="semibold">
              {c.firstName} {c.lastInitial.toUpperCase()}.
            </Text>
            <Text variant="small" weight="medium" color="muted">
              Age {ageOn(c.birthDate)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${c.firstName}`}
            onPress={() => onChange(value.filter((_, j) => j !== i))}
            style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          >
            <Icon name="close" size={24} />
          </Pressable>
        </View>
      ))}

      {!full && (
        <Col>
          <Half>
            <Field
              label="First name"
              value={firstName}
              onChangeText={(v) => {
                setFirstName(v);
                setError(undefined);
              }}
              maxLength={NAME_MAX}
              style={styles.grow}
            />
            <Field
              label="Last initial"
              value={lastInitial}
              onChangeText={(v) => {
                setLastInitial(v.slice(0, 1));
                setError(undefined);
              }}
              autoCapitalize="characters"
              maxLength={1}
              style={styles.initial}
            />
          </Half>
          <Field
            label="Birth date (YYYY-MM-DD)"
            value={birthDate}
            onChangeText={(v) => {
              setBirthDate(formatDateInput(v));
              setError(undefined);
            }}
            placeholder="2017-06-02"
            keyboardType="number-pad"
            maxLength={10}
            state={shownError ? 'error' : undefined}
          />
          {shownError && <ErrorText>{shownError}</ErrorText>}
          <Button
            label="Add child"
            variant="secondary"
            icon="plus"
            disabled={
              !firstName.trim() ||
              !lastInitial.trim() ||
              !isCompleteDate(birthDate) ||
              dateProblem !== null
            }
            onPress={add}
          />
        </Col>
      )}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  wrap: { gap: spacing.snug },
  grow: { flex: 1 },
  initial: { width: INITIAL },
  child: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  remove: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
}));
