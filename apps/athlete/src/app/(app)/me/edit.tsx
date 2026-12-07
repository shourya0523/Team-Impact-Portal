import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { NAME_MAX } from '@/components/limits';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { ROLE_LABEL } from '@/components/format';
import { StatusNote } from '@/components/stage';
import { openProfile } from '@/components/team';
import { ErrorText, Gutter, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, Input, makeStyles, Pill, RingAvatar } from '@/ui';

/** The crest in the mock-up (HfMeEdit). */
const CREST = 112;

/**
 * "/me/edit": the owner edits their plain profile (PRD §2): name now, the photo with uploads. Role,
 * team and company come from how they joined, so they're shown here but not editable.
 */
export default function EditProfileScreen() {
  const styles = useStyles();
  const { me, setMe } = useRole();
  const [firstName, setFirstName] = useState(me?.firstName ?? '');
  const [lastName, setLastName] = useState(me?.lastName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!me) return null;

  const changed = firstName.trim() !== me.firstName || lastName.trim() !== me.lastName;
  const save = () => {
    setBusy(true);
    setError(null);
    api
      .updateMe({ firstName: firstName.trim(), lastName: lastName.trim() })
      .then(
        (updated) => {
          setMe(updated);
          setSaved(true);
        },
        (e: unknown) => setError(describeError(e)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen
      back="Me"
      eyebrow="Your profile"
      title="Edit profile"
      accent="profile"
      footer={
        <Button
          label={busy ? 'Saving…' : 'Save'}
          onPress={save}
          disabled={busy || !changed || !firstName.trim() || !lastName.trim()}
        />
      }
    >
      <View style={styles.who}>
        <RingAvatar name={`${me.firstName} ${me.lastName}`} size={CREST} uri={me.avatarUrl} lead />
        <Pill label={ROLE_LABEL[me.role]} tone="attention" style={styles.pill} />
      </View>
      <Gutter gap="snug">
        <Input
          label="First name"
          value={firstName}
          onChangeText={(v) => {
            setFirstName(v);
            setSaved(false);
          }}
          autoComplete="given-name"
          maxLength={NAME_MAX}
        />
        <Input
          label="Last name"
          value={lastName}
          onChangeText={(v) => {
            setLastName(v);
            setSaved(false);
          }}
          autoComplete="family-name"
          maxLength={NAME_MAX}
        />
        {error && <ErrorText>{error}</ErrorText>}
        {saved && <StatusNote>Saved. Your team sees the new name now.</StatusNote>}
        <Button
          label="See my profile as others do"
          icon="eye"
          variant="secondary"
          onPress={() => openProfile(me.id)}
        />
      </Gutter>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  who: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xs },
  pill: { alignSelf: 'center' },
}));
