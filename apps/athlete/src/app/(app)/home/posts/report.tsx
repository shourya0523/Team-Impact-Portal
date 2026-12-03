import { router, useLocalSearchParams } from 'expo-router';
import { api } from '@/api';
import { leave, TopBar } from '@/components/feed/chrome';
import { PostHead } from '@/components/feed/post';
import { TitledSheet } from '@/components/feed/sheet';
import { blockable, ReportForm } from '@/components/Report';
import { TitleBlock } from '@/components/stage';
import { Async, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';

/**
 * "/home/posts/report?id=": report a post from its page, and optionally block its author (mock-up
 * HfReport): the post stays behind the scrim and the form comes up in a sheet over it. Closing the
 * sheet goes back to the post.
 */
export default function ReportPost() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useRole();
  const post = useApi(() => api.getPost(id), [id]);
  const close = leave({ pathname: '/home/posts/[id]', params: { id } });
  return (
    <Screen title="Report this post" bar={<TopBar back="Home" fallback="/home" />}>
      <TitleBlock eyebrow="Post" title="Conversation" accent="Conversation" />
      <Async state={post.state}>
        {(p) => (
          <>
            <PostHead post={p} />
            <TitledSheet visible title="Report this post" accent="post" onClose={close}>
              <ReportForm
                target={{ kind: 'post', id: p.id }}
                author={p.author.id === me?.id ? undefined : blockable(p.author, p.community.kind)}
                // The post is hidden for you now, so leave its page too.
                onClose={() => router.replace('/home')}
              />
            </TitledSheet>
          </>
        )}
      </Async>
    </Screen>
  );
}
