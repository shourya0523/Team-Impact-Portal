import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { COMMUNITY_CATEGORIES, type CommunityCategory } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { CATEGORY_LABEL, creatableKinds } from '@/components/format';
import { ErrorText, Gutter, Info, Screen, SectionLabel, Segmented } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { Button, Input, makeStyles, Text } from '@/ui';

const CATEGORY_HINT: Record<CommunityCategory, string> = {
  general: 'A shared interest, background or goal.',
  care_resources:
    'Talking about caring for someone and finding resources. Joining never means a member has a condition.',
};

/**
 * "/me/communities/new": an interest community, in one of two categories (General or Care &
 * resources). Every community is open: anyone joins in one tap and members are listed (open
 * community §5). Who can make one follows `community.create` (everyone but
 * teens). Name and description wait for review; names are unique per kind.
 */
export default function CreateCommunity() {
  const styles = useStyles();
  const { me } = useRole();
  const [category, setCategory] = useState<CommunityCategory>('general');
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const kind = creatableKinds(me)[0] ?? null;

  const submit = () => {
    if (!kind) return;
    setBusy(true);
    setError(null);
    api
      .createCommunity({ kind, category, name, about })
      .then(
        (c) => router.replace({ pathname: '/me/communities/[id]', params: { id: c.id } }),
        (e: unknown) => setError(describeError(e)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen
      close
      eyebrow="Communities"
      title="Create community"
      accent="community"
      footer={
        kind && (
          <Button
            label={busy ? 'Creating…' : 'Create community'}
            disabled={busy || !name.trim() || !about.trim()}
            onPress={submit}
          />
        )
      }
    >
      {!kind ? (
        <Gutter>
          <Text color="secondary">Creating communities isn’t available for your account.</Text>
        </Gutter>
      ) : (
        <>
          <View style={styles.block}>
            <SectionLabel>Category</SectionLabel>
            <Gutter>
              <View style={styles.block}>
                <Segmented
                  label="Category"
                  options={COMMUNITY_CATEGORIES.map((c) => ({
                    value: c,
                    label: CATEGORY_LABEL[c],
                  }))}
                  value={category}
                  onChange={setCategory}
                />
                <Text variant="small" color="muted">
                  {CATEGORY_HINT[category]}
                </Text>
              </View>
            </Gutter>
          </View>
          <Gutter>
            <Input label="Name" value={name} onChangeText={setName} maxLength={60} />
            <Input
              label="What it’s for"
              value={about}
              onChangeText={setAbout}
              multiline
              maxLength={500}
            />
            <Info label="Who can join" icon="people">
              Anyone can find it and join in one tap. Members are listed, and staff can make it
              official.
            </Info>
            <Info label="How you are protected" icon="shield">
              The name and description are checked before others can find it.
            </Info>
            {error && <ErrorText>{error}</ErrorText>}
          </Gutter>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  block: { gap: spacing.sm },
}));
