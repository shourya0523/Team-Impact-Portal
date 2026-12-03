import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { HexColor, type Team } from '@team-impact/contracts';
import {
  isReadableTeamColor,
  layout,
  onTeamColor,
  resolveTeamColor,
  spacing,
} from '@team-impact/ui-tokens';
import { api } from '@/api';
import { TitleBlock } from '@/components/stage';
import { NoTeam, useTeamId } from '@/components/team';
import { ColourPicker } from '@/components/team/ColourPicker';
import { FOOTER_ROOM, PageBar, PinnedFooter, SectionTitle } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Info, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { monogram } from '@/theme';
import { Button, Input, makeStyles, Text, useStage } from '@/ui';

const CREST = layout.avatar.lg;

function EditForm({ team }: { team: Team }) {
  const styles = useStyles();
  const stage = useStage();
  const [name, setName] = useState(team.name);
  const [about, setAbout] = useState(team.about ?? '');
  const [color, setColor] = useState(team.color ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typed = color.trim();
  const colorError = !typed
    ? undefined
    : !HexColor.safeParse(typed).success
      ? `Use a 6-digit hex colour like ${resolveTeamColor(null)}`
      : !isReadableTeamColor(typed)
        ? 'Text can’t be read on this colour. Pick a darker or lighter one.'
        : undefined;
  const nameError = name.trim() ? undefined : 'The team needs a name.';
  const swatch = resolveTeamColor(colorError ? null : typed || null);

  const save = () => {
    if (colorError || nameError) return;
    setBusy(true);
    api
      .updateTeam(team.id, {
        name: name.trim(),
        about: about.trim() || null,
        color: typed ? typed.toUpperCase() : null,
      })
      .then(
        () => router.back(),
        (e: Error) => {
          setBusy(false);
          setError(e.message);
        },
      );
  };

  return (
    <Screen
      title="Edit team"
      bar={<PageBar label="Team" />}
      floating={
        <PinnedFooter>
          <Button
            label={busy ? 'Saving…' : 'Save'}
            disabled={busy || !!colorError || !!nameError}
            onPress={save}
          />
        </PinnedFooter>
      }
    >
      <TitleBlock eyebrow="Team" title="Edit team" accent="team" />
      <Gutter>
        <Info label="College and sport" icon="lock">
          {team.college.name} · {team.sport} · Division {team.division}. Ask Team Impact to change
          these.
        </Info>
        <Input
          label="Team name"
          value={name}
          onChangeText={setName}
          maxLength={80}
          error={nameError}
        />
        <Input
          label="About the team"
          value={about}
          onChangeText={setAbout}
          maxLength={1000}
          multiline
          textAlignVertical="top"
          placeholder="What families and athletes should know"
        />
      </Gutter>
      <View style={styles.section}>
        <SectionTitle title="Team colour" accent="colour" />
        <Text variant="small" color="muted" style={styles.gutter}>
          Used on your team’s avatar and Impact Card stripes. Leave it empty for Team IMPACT navy.
        </Text>
      </View>
      <Gutter>
        <ColourPicker value={typed} fallback={swatch} onChange={setColor} />
        <View style={styles.colorRow}>
          <View
            style={[styles.crest, { backgroundColor: swatch, borderColor: stage.accent }]}
            accessibilityRole="image"
            accessibilityLabel="Team colour preview"
          >
            <Text variant="numeral" size="xs" style={{ color: onTeamColor(swatch) }}>
              {monogram(name.trim() || 'Team Impact')}
            </Text>
          </View>
          <View style={styles.grow}>
            <Input
              label="Hex colour"
              placeholder={resolveTeamColor(null)}
              value={color}
              onChangeText={setColor}
              autoCapitalize="characters"
              maxLength={7}
              error={colorError}
            />
          </View>
        </View>
        {typed !== '' && (
          <Button label="Use Team IMPACT navy" variant="secondary" onPress={() => setColor('')} />
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </Gutter>
      <View style={styles.footerRoom} />
    </Screen>
  );
}

/** "/team/edit": coaches (and staff) edit the team's name, colour and about. The logo uploads separately. */
export default function EditTeam() {
  const teamId = useTeamId();
  const roster = useApi(() => (teamId ? api.roster(teamId) : Promise.resolve(null)), [teamId]);
  const r = roster.state.status === 'ready' ? roster.state.data : null;
  // The form is its own screen, so its Save bar can be pinned over the content.
  if (r?.canManage) return <EditForm team={r.team} />;
  return (
    <Screen title="Edit team" bar={<PageBar label="Team" />}>
      <TitleBlock eyebrow="Team" title="Edit team" accent="team" />
      <Async state={roster.state} onRetry={roster.reload}>
        {(loaded) =>
          !loaded ? (
            <Gutter>
              <NoTeam />
            </Gutter>
          ) : (
            <Gutter>
              <ErrorText>Only your team’s coaches can edit the team.</ErrorText>
            </Gutter>
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  grow: { flex: 1 },
  gutter: { paddingHorizontal: spacing.md },
  section: { gap: spacing.sm, marginTop: spacing.xs },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  crest: {
    width: CREST,
    height: CREST,
    borderRadius: CREST / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRoom: { height: FOOTER_ROOM },
}));
