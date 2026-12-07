import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { ChildProfile } from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { NAME_MAX } from '@/components/limits';
import { api, ApiRequestError, uploadPhoto, UploadProblem } from '@/api';
import { describeError } from '@/api/errors';
import { validateChildProfile } from '@/components/childProfile';
import { CheckRow } from '@/components/signup';
import { Async, ErrorText, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { monogram } from '@/theme';
import {
  Button,
  Input,
  LitBorder,
  makeStyles,
  RingAvatar,
  Text,
  useLightTeam,
  useStage,
} from '@/ui';

/** The child's big ringed initial (mock-up `crest`, 84) and the team's small one beside its name. */
const CHILD = layout.avatar.lg + spacing.md + spacing.xs;
const TEAM = layout.avatar.xs;

/**
 * Adds or changes the child's photo (PRD F3) through the one upload path. The parent first
 * confirms they have the right to share it, which the API requires for every photo. Who sees it
 * is the screen's "Who can see this" note: the team and family only.
 */
function ChildPhoto({
  child,
  onChange,
}: {
  child: ChildProfile;
  onChange: (c: ChildProfile) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async () => {
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      // A square crop re-encodes the photo, and 'compatible' asks iOS for JPEG rather than HEIC,
      // which browsers can't show and the API doesn't accept.
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      await uploadPhoto(asset.uri, { purpose: 'child_photo', childId: child.id }, asset.mimeType);
      const updated = (await api.children()).find((c) => c.id === child.id);
      if (updated) onChange(updated);
      setOpen(false);
      setRights(false);
    } catch (e) {
      setError(
        e instanceof UploadProblem
          ? e.message
          : e instanceof ApiRequestError
            ? describeError(e)
            : 'The photo didn’t upload. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button
        label={child.photoUrl ? 'Change photo' : 'Add photo'}
        icon="camera"
        variant="secondary"
        size="sm"
        onPress={() => setOpen(true)}
      />
    );
  }
  return (
    <View style={styles.field}>
      <CheckRow
        label={`I have the right to share this photo of ${child.firstName}`}
        checked={rights}
        onToggle={() => setRights((r) => !r)}
      />
      {error && <ErrorText>{error}</ErrorText>}
      <View style={styles.buttons}>
        <View style={styles.wide}>
          <Button
            label="Cancel"
            variant="secondary"
            size="sm"
            stretch
            onPress={() => {
              setOpen(false);
              setRights(false);
              setError(null);
            }}
          />
        </View>
        <View style={styles.wide}>
          <Button
            label={busy ? 'Uploading…' : 'Choose photo'}
            size="sm"
            stretch
            disabled={!rights || busy}
            onPress={() => void choose()}
          />
        </View>
      </View>
    </View>
  );
}

/** The parent edits what the team sees: first name, age and an optional interests bio (PRD F3). */
function ChildCard({ child }: { child: ChildProfile }) {
  const styles = useStyles();
  const stage = useStage();
  const [current, setCurrent] = useState(child);
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState(child.firstName);
  const [age, setAge] = useState(String(child.age));
  const [bio, setBio] = useState(child.bio ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    if (busy) return;
    // Checked here too, so health details and invalid values never leave the phone.
    const checked = validateChildProfile({ firstName, age, bio });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    setError(null);
    return api
      .updateChild(child.id, checked.data)
      .then(
        (c) => {
          setCurrent(c);
          setEditing(false);
        },
        (e: unknown) => setError(describeError(e)),
      )
      .finally(() => setBusy(false));
  };

  const cancel = () => {
    setFirstName(current.firstName);
    setAge(String(current.age));
    setBio(current.bio ?? '');
    setError(null);
    setEditing(false);
  };

  return (
    <View style={styles.block}>
      <Gutter>
        <LitBorder contentStyle={styles.panel}>
          <View style={styles.row}>
            <RingAvatar name={current.firstName} uri={current.photoUrl} lead size={CHILD} />
            <View style={styles.grow}>
              <Text variant="display" size="xl" accessibilityRole="header" numberOfLines={1}>
                {current.firstName},{' '}
                <Text
                  variant="display"
                  size="xl"
                  accessibilityRole="none"
                  style={{ color: stage.accent }}
                >
                  {current.age}
                </Text>
              </Text>
              {current.team ? (
                <View style={styles.team}>
                  <RingAvatar
                    name={monogram(current.team.name).split('').join(' ')}
                    lead
                    size={TEAM}
                  />
                  <Text variant="small" color="muted" style={styles.grow}>
                    {current.team.college.name} {current.team.name}
                  </Text>
                </View>
              ) : (
                <Text variant="small" color="muted">
                  Not on a team right now
                </Text>
              )}
            </View>
          </View>
          {current.bio ? (
            <Text variant="lead">{current.bio}</Text>
          ) : (
            <Text variant="small" color="secondary">
              Add a few interests so the team gets to know {current.firstName}.
            </Text>
          )}
          <ChildPhoto child={current} onChange={setCurrent} />
          <View style={styles.buttons}>
            <Button label="Edit" icon="edit" size="sm" onPress={() => setEditing(true)} />
            <View style={styles.wide}>
              <Button
                label="See as the team does"
                variant="secondary"
                size="sm"
                stretch
                onPress={() =>
                  router.push({ pathname: '/child/profile/[id]', params: { id: current.id } })
                }
              />
            </View>
          </View>
        </LitBorder>
      </Gutter>
      {editing && (
        <>
          <SectionLabel>Edit</SectionLabel>
          <Gutter>
            <View style={styles.pair}>
              <View style={styles.grow}>
                <Input
                  label="First name"
                  value={firstName}
                  onChangeText={(v) => {
                    setFirstName(v);
                    setError(null);
                  }}
                  maxLength={NAME_MAX}
                />
              </View>
              <View style={styles.grow}>
                <Input
                  label="Age"
                  value={age}
                  onChangeText={(v) => {
                    setAge(v);
                    setError(null);
                  }}
                  keyboardType="number-pad"
                />
              </View>
            </View>
            <View style={styles.field}>
              <Input
                label="Interests (optional)"
                value={bio}
                onChangeText={(v) => {
                  setBio(v);
                  setError(null);
                }}
                multiline
                textAlignVertical="top"
                maxLength={300}
                placeholder="Favourite position, teams, hobbies"
              />
              <Text variant="small" color="muted">
                No health details here, please. Just what your child would like the team to know.
              </Text>
            </View>
            {error && <ErrorText>{error}</ErrorText>}
            <View style={styles.buttons}>
              <Button
                label="Cancel"
                variant="secondary"
                size="sm"
                stretch
                disabled={busy}
                onPress={cancel}
              />
              <Button
                label={busy ? 'Saving…' : 'Save'}
                size="sm"
                stretch
                disabled={busy}
                onPress={save}
              />
            </View>
          </Gutter>
        </>
      )}
    </View>
  );
}

/** "/child": the parent runs their child's profile. Children never sign in. */
export default function ChildProfileScreen() {
  const { state } = useApi(() => api.children());
  // A parent's team is their child's: its colour lights the app once the children have loaded.
  useLightTeam(state.status === 'ready' ? state.data[0]?.team?.color : undefined);
  return (
    <Screen eyebrow="Your family" title="Child profile" accent="profile">
      <Gutter>
        <Info label="Who can see this" icon="lock">
          Visible only to your team and family. Never in search, recruiter views or card exports.
        </Info>
      </Gutter>
      <SectionLabel>Your children</SectionLabel>
      <Async state={state}>
        {(children) =>
          children.length === 0 ? (
            <Gutter>
              <Text color="secondary">
                Your child’s profile appears here once the coach approves your join request.
              </Text>
            </Gutter>
          ) : (
            children.map((c) => <ChildCard key={c.id} child={c} />)
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  block: { gap: spacing.md },
  panel: { padding: spacing.md, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  team: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, gap: spacing.xs },
  wide: { flex: 1, flexDirection: 'row' },
  buttons: { flexDirection: 'row', gap: spacing.snug },
  pair: { flexDirection: 'row', gap: spacing.snug },
  field: { gap: spacing.sm },
}));
