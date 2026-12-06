import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canPostIn } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { WherePicker } from '@/components/feed/form';
import { Async, ErrorText, Gutter, Info, Screen } from '@/components/ui';
import { markPostsChanged } from '@/hooks/postsChanged';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Input, Text } from '@/ui';

/**
 * "/home/compose": a new post into one community. Staff, coaches, athletes and members post in any
 * community they belong to; teens only in their team's (T3); parents and recruiters don't post.
 * Every post waits for review before anyone else sees it (P5). `?communityId=` preselects one.
 * Mock-up HfCompose: a close bar, "NEW POST", the community chips, the fields, and the actions
 * pinned at the bottom.
 */
export default function Compose() {
  const { role } = useRole();
  const params = useLocalSearchParams<{ communityId?: string }>();
  const { state } = useApi(() => api.communities());
  const [picked, setPicked] = useState<string | null>(params.communityId ?? null);
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const options =
    role && state.status === 'ready' ? state.data.filter((x) => canPostIn(role, x)) : [];
  const communityId =
    picked && options.some((x) => x.id === picked)
      ? picked
      : options.length === 1
        ? options[0]!.id
        : null;
  const canPost = !!role && role !== 'parent' && role !== 'recruiter';
  const submit = () => {
    if (!communityId) return setError('Pick a community.');
    setBusy(true);
    setError(null);
    api
      .createPost(communityId, {
        text,
        ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
      })
      .then(
        (p) => {
          // Home and the community page refresh when you go back, so the post shows there.
          markPostsChanged();
          router.replace({ pathname: '/home/posts/[id]', params: { id: p.id } });
        },
        (e: Error) => setError(describeError(e)),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen
      close
      fallback="/home"
      eyebrow={role === 'teen' ? 'Team only' : 'Share'}
      title="New post"
      accent="post"
      footer={
        canPost &&
        state.status === 'ready' && (
          <>
            <Button
              label={busy ? 'Posting…' : 'Post'}
              disabled={busy || !text.trim() || !communityId}
              onPress={submit}
            />
            {role !== 'teen' && (
              <Button
                label="Make it an event"
                variant="secondary"
                icon="calendar"
                onPress={() =>
                  router.push(
                    communityId
                      ? { pathname: '/events/new', params: { communityId } }
                      : '/events/new',
                  )
                }
              />
            )}
          </>
        )
      }
    >
      <Async state={state}>
        {() =>
          canPost ? (
            <Gutter gap="lg">
              <WherePicker
                label="Where"
                options={options}
                value={communityId}
                onChange={setPicked}
              />
              <View style={styles.fields}>
                <Input
                  label="What’s happening?"
                  value={text}
                  onChangeText={setText}
                  multiline
                  numberOfLines={5}
                  maxLength={2000}
                  placeholder="Share an update with your community"
                />
                <Input
                  icon="image"
                  label="Photo link (optional)"
                  value={imageUrl}
                  onChangeText={setImageUrl}
                  autoCapitalize="none"
                  keyboardType="url"
                  placeholder="https://"
                />
              </View>
              <Info label="How you are protected" icon="shield">
                Every post is checked before others see it. If yours needs a closer look, it shows
                as “Waiting for review” until Team Impact checks it.
              </Info>
              {error && <ErrorText>{error}</ErrorText>}
            </Gutter>
          ) : (
            <Gutter>
              <Text color="secondary">
                You can rally and comment on posts, but posting isn’t available for your account.
              </Text>
            </Gutter>
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.snug + spacing['2xs'] },
});
