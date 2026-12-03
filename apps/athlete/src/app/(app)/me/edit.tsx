import { useState } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { api, ApiRequestError } from '@/api';
import { ROLE_LABEL } from '@/components/format';
import { Crest, initials, PageTitle, StatusNote, TopBar } from '@/components/me/parts';
import { openProfile } from '@/components/team';
import { ErrorText, Gutter, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, Input, makeStyles, Pill } from '@/ui';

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
        (e: Error) =>
          setError(
            // Show the field's own message (e.g. "Too small") instead of a generic failure.
            e instanceof ApiRequestError && e.body.error.issues?.[0]
              ? e.body.error.issues[0].message
              : e.message,
          ),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen title="Edit profile" bar={<TopBar title="Me" />}>
      <PageTitle eyebrow="Your profile" title="Edit profile" accent="profile" />
      <View style={styles.who}>
        <Crest label={initials(me.firstName, me.lastName)} size={CREST} uri={me.avatarUrl} lit />
        <View>
          <Pill label={ROLE_LABEL[me.role]} tone="attention" />
        </View>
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
        />
        <Input
          label="Last name"
          value={lastName}
          onChangeText={(v) => {
            setLastName(v);
            setSaved(false);
          }}
          autoComplete="family-name"
        />
        {error && <ErrorText>{error}</ErrorText>}
        {/* Inline, not pinned: the tab bar's scrim would dim a bar pinned above it. */}
        <Button
          label={busy ? 'Saving…' : 'Save'}
          onPress={save}
          disabled={busy || !changed || !firstName.trim() || !lastName.trim()}
        />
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
}));
