import { router, useLocalSearchParams } from 'expo-router';
import { api } from '@/api';
import { PostHead } from '@/components/feed/post';
import { blockable, ReportForm } from '@/components/Report';
import { leave } from '@/components/stage';
import { Async, Screen, useHideTabBar } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Sheet } from '@/ui';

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
  // The sheet covers the bottom of the screen, as the mock-up draws it: no tab bar under it.
  useHideTabBar();
  return (
    <Screen back="Home" fallback="/home" eyebrow="Post" title="Conversation" accent>
      <Async state={post.state}>
        {(p) => (
          <>
            <PostHead post={p} />
            <Sheet visible title="Report this post" accent="post" onClose={close}>
              <ReportForm
                target={{ kind: 'post', id: p.id }}
                author={p.author.id === me?.id ? undefined : blockable(p.author, p.community.kind)}
                // The post is hidden for you now, so leave its page too.
                onClose={() => router.replace('/home')}
              />
            </Sheet>
          </>
        )}
      </Async>
    </Screen>
  );
}
