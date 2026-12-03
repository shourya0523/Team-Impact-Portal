import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { CreatableCommunityKind } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { creatableKinds } from '@/components/format';
import { TitleBlock } from '@/components/stage';
import { FOOTER_ROOM, PageBar, PinnedFooter } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Info, Screen, SectionLabel, Segmented } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Input, makeStyles, Text } from '@/ui';

const KIND_COPY: Record<CreatableCommunityKind, { label: string; hint: string }> = {
  interest: {
    label: 'Interest',
    hint: 'A shared interest, background or goal. Staff can make an open one official.',
  },
  medical: {
    label: 'Medical',
    hint: 'For families and supporters. Membership is private: never on a profile, in search or shown to recruiters.',
  },
};

type Access = 'open' | 'private';

/**
 * "/me/communities/new": an interest or medical community, open or private (set now, for good).
 * Who can make which follows PRD §5 (`community.create`): parents make medical ones only; teens
 * and recruiters make neither medical nor interest. The medical kind is gone entirely when its
 * switch is off. Name and description wait for review; names are unique per kind.
 */
export default function CreateCommunity() {
  const styles = useStyles();
  const { me } = useRole();
  const { state } = useApi(() => api.flags());
  const [picked, setPicked] = useState<CreatableCommunityKind | null>(null);
  const [access, setAccess] = useState<Access>('open');
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flags = state.status === 'ready' ? state.data : null;
  const kinds = flags ? creatableKinds(me, flags) : [];
  const kind = picked && kinds.includes(picked) ? picked : (kinds[0] ?? null);

  const submit = () => {
    if (!kind) return;
    setBusy(true);
    setError(null);
    api
      .createCommunity({ kind, name, about, private: access === 'private' })
      .then(
        (c) => router.replace({ pathname: '/me/communities/[id]', params: { id: c.id } }),
        (e: Error) => setError(e.message),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen
      title="Create community"
      bar={<PageBar close />}
      floating={
        kind && (
          <PinnedFooter>
            <Button
              label={busy ? 'Creating…' : 'Create community'}
              disabled={busy || !name.trim() || !about.trim()}
              onPress={submit}
            />
          </PinnedFooter>
        )
      }
    >
      <TitleBlock eyebrow="Communities" title="Create community" accent="community" />
      <Async state={state}>
        {() =>
          !kind ? (
            <Gutter>
              <Text color="secondary">Creating communities isn’t available for your account.</Text>
            </Gutter>
          ) : (
            <>
              <Gutter>
                <View style={styles.block}>
                  {kinds.length > 1 && (
                    <Segmented
                      label="Kind of community"
                      options={kinds.map((k) => ({ value: k, label: KIND_COPY[k].label }))}
                      value={kind}
                      onChange={setPicked}
                    />
                  )}
                  <Text variant="small" color="muted">
                    {KIND_COPY[kind].hint}
                  </Text>
                </View>
                <Input label="Name" value={name} onChangeText={setName} maxLength={60} />
                <Input
                  label="What it’s for"
                  value={about}
                  onChangeText={setAbout}
                  multiline
                  maxLength={500}
                  textAlignVertical="top"
                />
              </Gutter>
              <View style={styles.block}>
                <SectionLabel>Who can see posts and members</SectionLabel>
                <Gutter>
                  <View style={styles.block}>
                    <Segmented
                      label="Who can see posts and members"
                      options={[
                        { value: 'open', label: 'Open' },
                        { value: 'private', label: 'Private' },
                      ]}
                      value={access}
                      onChange={setAccess}
                    />
                    {access === 'open' ? (
                      <Text variant="small" color="muted">
                        Anyone who can join sees its posts and joins straight away.
                      </Text>
                    ) : (
                      <Text variant="small" color="muted">
                        You approve who joins. A private community{' '}
                        <Text variant="small" weight="semibold" color="ink">
                          can’t become official
                        </Text>
                        . You can’t change this later.
                      </Text>
                    )}
                  </View>
                </Gutter>
              </View>
              <Gutter>
                <Info label="How you are protected" icon="shield">
                  The name and description are checked before others can find it.
                  {access === 'private'
                    ? ' People can find it by name, but posts, events and members are for members only.'
                    : ''}
                </Info>
                {error && <ErrorText>{error}</ErrorText>}
              </Gutter>
              <View style={styles.footerRoom} />
            </>
          )
        }
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  block: { gap: spacing.sm },
  footerRoom: { height: FOOTER_ROOM },
}));
