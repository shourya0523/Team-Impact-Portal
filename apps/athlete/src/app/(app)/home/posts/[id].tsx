import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { canCommentIn } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { Rally } from '@/components/activity';
import { FormActions, TopBar } from '@/components/feed/chrome';
import { CommentBar, CommentRow, PostHead, ReportLink } from '@/components/feed/post';
import { TitleBlock } from '@/components/stage';
import { Async, EmptyState, ErrorText, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { makeStyles } from '@/ui';

/**
 * "/home/posts/[id]": one post, its comments, Rally, and a comment box (mock-up HfPost). Comments
 * wait for review like posts. Recruiters don't comment; teens comment only inside their team
 * community.
 */
export default function PostDetail() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { role } = useRole();
  const post = useApi(() => api.getPost(id), [id]);
  const comments = useApi(() => api.comments(id), [id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = (text: string) => {
    setBusy(true);
    setError(null);
    return api
      .addComment(id, text)
      .then(
        () => {
          comments.reload();
          return true;
        },
        (e: Error) => {
          setError(describeError(e));
          return false;
        },
      )
      .finally(() => setBusy(false));
  };

  return (
    <Screen title="Conversation" bar={<TopBar back="Home" fallback="/home" />}>
      <TitleBlock eyebrow="Post" title="Conversation" accent="Conversation" />
      <Async
        state={post.state}
        onRetry={post.reload}
        notFound={
          <Gutter>
            <EmptyState title="Post not available">
              It may have been removed, or you blocked or reported it.
            </EmptyState>
          </Gutter>
        }
      >
        {(p) => {
          const held = p.moderation !== 'approved';
          const canComment = !!role && !held && canCommentIn(role, p.community.kind);
          return (
            <View>
              <PostHead post={p} />
              <View style={styles.actions}>
                {role !== 'recruiter' && <Rally post={p} plain />}
                <View style={styles.grow} />
                <ReportLink
                  onPress={() =>
                    router.push({ pathname: '/home/posts/report', params: { id: p.id } })
                  }
                />
              </View>
              <SectionLabel>Comments</SectionLabel>
              <View style={styles.comments}>
                <Async state={comments.state} onRetry={comments.reload}>
                  {(list) =>
                    list.length ? (
                      list.map((c) => (
                        <CommentRow
                          key={c.id}
                          c={c}
                          where={p.community.kind}
                          onChanged={comments.reload}
                        />
                      ))
                    ) : (
                      <Gutter>
                        <EmptyState title="No comments yet">
                          {canComment ? 'Be the first to say something.' : undefined}
                        </EmptyState>
                      </Gutter>
                    )
                  }
                </Async>
              </View>
              {canComment && (
                <FormActions>
                  {error && <ErrorText>{error}</ErrorText>}
                  <CommentBar busy={busy} onSend={send} />
                </FormActions>
              )}
            </View>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing['2xs'],
  },
  grow: { flex: 1 },
  comments: { marginTop: spacing.sm, marginBottom: spacing.md },
}));
