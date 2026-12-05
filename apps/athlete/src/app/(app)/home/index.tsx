import { router, useFocusEffect } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { CalendarEvent, Community, FeedScope } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { monthDay } from '@/components/format';
import { PostCard } from '@/components/post-card';
import { BrandBar, CommunityTiles, Fab, Ticket, type Tile } from '@/components/stage';
import { FeedSkeleton } from '@/components/post-skeleton';
import {
  Async,
  Chip,
  EmptyState,
  Gutter,
  PageFooter,
  RefreshError,
  ScreenList,
} from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRefreshOnPostsChanged } from '@/hooks/postsChanged';
import { usePaged } from '@/hooks/usePaged';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import { makeStyles } from '@/ui';

/** What each chip says when it has no posts; `find` offers a way to join communities. */
const EMPTY: Record<FeedScope, { title: string; body: string; find: boolean }> = {
  all: {
    title: 'Nothing here yet',
    body: 'Posts from your team and the communities you join show up here.',
    find: true,
  },
  team: {
    title: 'Nothing from your team yet',
    body: 'When your team posts, it shows up here.',
    find: false,
  },
  communities: {
    title: 'No community posts yet',
    body: 'Posts from communities you join show up here.',
    find: true,
  },
};
const isPrivate = (x: Community) =>
  x.kind === 'team' || ((x.kind === 'interest' || x.kind === 'medical') && x.private);

/**
 * A row of shortcuts to the communities you're in, medical ones included (PRD v2.3): only you see
 * this row, so it shows your own memberships. Private communities carry a small lock. Your team
 * and Team Impact get the lit ring.
 */
function useCommunityTiles(communities: Community[]): Tile[] {
  const open = (id: string) => router.push({ pathname: '/me/communities/[id]', params: { id } });
  return [
    ...communities
      .filter((x) => x.myMembership)
      .map((x) => ({
        id: x.id,
        label:
          x.kind === 'team_impact'
            ? 'Team Impact'
            : x.kind === 'team'
              ? 'My team'
              : x.name.split(' ')[0]!,
        mono: x.kind === 'team_impact' ? 'TI' : monogram(x.name, x.kind === 'team'),
        lit: x.kind === 'team' || x.kind === 'team_impact',
        locked: isPrivate(x),
        onPress: () => open(x.id),
      })),
    {
      id: 'more',
      label: 'Find more',
      icon: 'plus' as const,
      onPress: () => router.push('/me/communities'),
    },
  ];
}

/** "Home game vs Bates" in Tufts' feed → TUFTS vs BATES; anything else keeps its title. */
const matchUp = (e: CalendarEvent) => {
  const m = e.title.match(/\bvs\.?\s+(.+)$/i);
  if (!m) return { title: e.title };
  return { home: e.community.name.split(' ')[0]!, away: m[1]!.trim() };
};

/** The next thing on your calendar, as a ticket. Nothing upcoming, no ticket. */
function NextUp({ events }: { events: CalendarEvent[] }) {
  const styles = useStyles();
  const now = Date.now();
  const next = events
    .filter((e) => new Date(e.startsAt).getTime() >= now && e.moderation === 'approved')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (!next) return null;
  const d = monthDay(next.startsAt);
  const eyebrow = `Next up · ${d.weekday} ${d.time} · ${next.location}`;
  return (
    <View style={styles.gutter}>
      <Ticket
        eyebrow={eyebrow}
        {...matchUp(next)}
        torn={next.myRsvp === 'going'}
        accessibilityLabel={`${eyebrow}. ${next.title}${next.myRsvp === 'going' ? '. You’re going' : ''}`}
        onPress={() => router.push({ pathname: '/events/[id]', params: { id: next.id } })}
      />
    </View>
  );
}

/**
 * "/home": posts from your communities, team first, then your other communities (medical and
 * private ones included), then Team Impact. Parents and recruiters don't post,
 * so they get no compose button (F5).
 */
export default function Home() {
  const styles = useStyles();
  const { role, me } = useRole();
  // Recruiters, mentors and staff have no team, so "My team" would be empty: no chips for them.
  const hasTeam = (me?.teamIds.length ?? 0) > 0;
  const [chosen, setFilter] = useState<FeedScope>('all');
  const filter: FeedScope = hasTeam ? chosen : 'all';
  // A new list from page 1 per chip: the server filters, so every page is full (step 3a, `scope`).
  const feed = usePaged((cursor) => api.feed(cursor, filter), [filter]);
  useRefreshOnPostsChanged(feed.refresh);
  const communities = useApi(() => api.communities());
  const events = useApi(() => api.events());
  const tiles = useCommunityTiles(
    communities.state.status === 'ready' ? communities.state.data : [],
  );
  // The bell's dot means something unread; checked again whenever Home is back in view, so it
  // clears after reading them on the notifications screen.
  const notifications = useApi(() => api.notifications());
  useFocusEffect(notifications.reload);
  const unread = notifications.state.status === 'ready' ? notifications.state.data.unreadCount : 0;
  const canPost = role !== 'parent' && role !== 'recruiter';

  return (
    <ScreenList
      title="Home"
      bleed
      bar={
        <BrandBar
          me={me && { name: `${me.firstName} ${me.lastName}`, photoUrl: me.avatarUrl }}
          unread={unread}
        >
          {communities.state.status === 'ready' && role !== 'recruiter' && (
            <CommunityTiles tiles={tiles} label="Your communities" />
          )}
        </BrandBar>
      }
      floating={canPost && <Fab label="New post" onPress={() => router.push('/home/compose')} />}
      top={
        <>
          {hasTeam && (
            <View style={styles.chips}>
              <Chip label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
              <Chip
                label="My team"
                selected={filter === 'team'}
                onPress={() => setFilter('team')}
              />
              <Chip
                label="Communities"
                selected={filter === 'communities'}
                onPress={() => setFilter('communities')}
              />
            </View>
          )}
          {events.state.status === 'ready' && role !== 'recruiter' && (
            <NextUp events={events.state.data} />
          )}
          <RefreshError failure={feed.failure} onRetry={feed.refresh} />
        </>
      }
      data={feed.state.status === 'ready' ? feed.state.data : []}
      renderItem={(p) => <PostCard post={p} onRemove={feed.remove} />}
      onEndReached={feed.loadMore}
      refreshing={feed.refreshing}
      onRefresh={() => {
        // A community joined elsewhere shows in the tiles too.
        communities.reload();
        events.reload();
        feed.refresh();
      }}
      empty={
        <Async state={feed.state} loading={<FeedSkeleton />} onRetry={feed.refresh}>
          {() => (
            <Gutter>
              <EmptyState
                title={EMPTY[filter].title}
                action={
                  EMPTY[filter].find && role !== 'recruiter'
                    ? { label: 'Find communities', onPress: () => router.push('/me/communities') }
                    : undefined
                }
              >
                {EMPTY[filter].body}
              </EmptyState>
            </Gutter>
          )}
        </Async>
      }
      footer={
        <PageFooter
          loading={feed.loadingMore}
          failure={feed.failure}
          caughtUp={feed.caughtUp}
          onRetry={feed.retryMore}
        />
      }
    />
  );
}

const useStyles = makeStyles(() => ({
  chips: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md },
  gutter: { paddingHorizontal: spacing.md },
}));
