import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useContext, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { canJoinCommunity, canPostIn, type Community } from '@team-impact/contracts';
import { alpha, layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { KIND_LABEL, ROLE_LABEL, shortDate } from '@/components/format';
import { HeldNote } from '@/components/activity';
import { ReportButton } from '@/components/Report';
import { SwitchRow } from '@/components/SwitchRow';
import { CommunityEvents, CommunityMembers } from '@/components/community-tabs';
import { PostCard } from '@/components/post-card';
import { FeedSkeleton } from '@/components/post-skeleton';
import { StatusNote, TopBar } from '@/components/stage';
import { PersonLine, UnderlineTabs } from '@/components/team/kit';
import { Async, BottomChrome, ErrorText, Info, PageFooter, RefreshError } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRefreshOnPostsChanged } from '@/hooks/postsChanged';
import { usePaged } from '@/hooks/usePaged';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import {
  Button,
  Icon,
  lightAt,
  LitBorder,
  LitEdge,
  makeStyles,
  Pill,
  StageLight,
  Text,
  useScrollLight,
  useStage,
  useTheme,
  type PillTone,
} from '@/ui';

/** The cover under the bar (mock-up `cover`, 230). */
const COVER = layout.app.photo / 2 + spacing.xs;

type Tab = 'posts' | 'events' | 'members';
const TABS: { value: Tab; label: string }[] = [
  { value: 'posts', label: 'Posts' },
  { value: 'events', label: 'Events' },
  { value: 'members', label: 'Members' },
];
/** Joining or leaving changes what the Events and Members tabs may show, so they reload. */
const tabKey = (x: Community) => `${x.id}:${x.myMembership ? 'in' : 'out'}`;

/** "Recruiters can find me through this community": separate from joining (PRD §7). */
function Findable({
  community,
  onChange,
}: {
  community: Community & { kind: 'interest' };
  onChange: (c: Community) => void;
}) {
  const styles = useStyles();
  const on = community.myMembership?.recruiterSearchOptIn ?? false;
  const [error, setError] = useState<string | null>(null);
  const toggle = () =>
    api.setFindable(community.id, !on).then(onChange, (e: Error) => setError(describeError(e)));
  return (
    <LitBorder contentStyle={styles.panel}>
      <SwitchRow
        label="Recruiters can find me through this community"
        detail="Separate from joining. Only your published Impact Card shows, and every search like this is logged. Turn it off anytime."
        value={on}
        onChange={toggle}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </LitBorder>
  );
}

/** The creator's queue for a private community: approve or decline each request. */
function JoinRequests({ communityId, onChange }: { communityId: string; onChange: () => void }) {
  const styles = useStyles();
  const { state, reload } = useApi(() => api.communityJoinRequests(communityId), [communityId]);
  const decide = (userId: string, decision: 'approve' | 'decline') =>
    api.decideCommunityJoin(communityId, userId, decision).then(() => {
      reload();
      onChange();
    });
  return (
    <Async state={state}>
      {(requests) =>
        requests.length > 0 && (
          <LitBorder contentStyle={styles.panel}>
            <View style={styles.between}>
              <Text variant="display" size="sm" accessibilityRole="header">
                Asking to join
              </Text>
              <Pill label={`${requests.length} waiting`} tone="attention" caps={false} />
            </View>
            {requests.map((r) => {
              const name = `${r.user.firstName} ${r.user.lastName}`;
              return (
                <View key={r.user.id} style={[styles.request, styles.ruled]}>
                  <PersonLine
                    name={name}
                    uri={r.user.avatarUrl}
                    detail={`${ROLE_LABEL[r.user.role]} · asked ${shortDate(r.requestedAt)}`}
                    top={false}
                    gutter={false}
                  />
                  <View style={styles.buttons}>
                    <Button
                      label="Decline"
                      variant="secondary"
                      size="sm"
                      stretch
                      accessibilityLabel={`Decline ${name}`}
                      onPress={() => decide(r.user.id, 'decline')}
                    />
                    <Button
                      label="Approve"
                      icon="check"
                      size="sm"
                      stretch
                      accessibilityLabel={`Approve ${name}`}
                      onPress={() => decide(r.user.id, 'approve')}
                    />
                  </View>
                </View>
              );
            })}
          </LitBorder>
        )
      }
    </Async>
  );
}

/** "First-gen *athletes*": the last word in the accent, as every title on the stage. */
function CoverTitle({ name }: { name: string }) {
  const stage = useStage();
  const cut = name.lastIndexOf(' ');
  return (
    <Text variant="display" size="xl" accessibilityRole="header" numberOfLines={3}>
      {cut > 0 ? name.slice(0, cut + 1) : ''}
      <Text variant="display" size="xl" accessibilityRole="none" style={{ color: stage.accent }}>
        {cut > 0 ? name.slice(cut + 1) : name}
      </Text>
    </Text>
  );
}

/** "/me/communities/[id]": a community's page and its own feed. */
export default function CommunityDetail() {
  const styles = useStyles();
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { role, me } = useRole();
  const chromeInset = useContext(BottomChrome);
  const community = useApi(() => api.community(id), [id]);
  const posts = usePaged((cursor) => api.communityPosts(id, cursor), [id]);
  useRefreshOnPostsChanged(posts.refresh);
  const [override, setOverride] = useState<Community | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('posts');
  const [barRoom, setBarRoom] = useState(0);
  // The stage light drifts with the scroll, as on every other screen (UI thread only).
  const light = useScrollLight();
  const onScroll = useAnimatedScrollHandler((e) => {
    light.value = lightAt(e.contentOffset.y);
  });

  const leave = () =>
    api.leaveCommunity(id).then(
      (x) => {
        setOverride(x);
        posts.refresh();
      },
      (e: Error) => setError(describeError(e)),
    );

  const join = () =>
    api.joinCommunity(id).then(
      (x) => {
        setOverride(x);
        posts.refresh();
      },
      (e: Error) => setError(describeError(e)),
    );

  /** Pull to refresh: the community (membership, counts) and its posts from page 1. */
  const refresh = () => {
    setOverride(null);
    community.reload();
    posts.refresh();
  };

  const loaded = community.state.status === 'ready' ? (override ?? community.state.data) : null;
  const reportable =
    loaded &&
    (loaded.kind === 'interest' || loaded.kind === 'medical') &&
    loaded.createdBy?.id !== me?.id;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <StageLight />
      <Async state={community.state} onRetry={community.reload}>
        {(fetched) => {
          const x = override ?? fetched;
          const official = x.kind === 'interest' && x.official;
          const userMade = x.kind === 'interest' || x.kind === 'medical' ? x : null;
          const isPrivate = userMade?.private ?? false;
          const isCreator = !!me && userMade?.createdBy?.id === me.id;
          // A medical community's creator is named to nobody but themselves (PRD §5).
          const approver = userMade?.createdBy?.firstName;
          // A new community waits for Team Impact to check its name and description; until then
          // only its creator (and staff) can see it, so there's no one to post to or join with.
          const held = x.moderation !== 'approved';
          const canPost = !!role && canPostIn(role, x);
          const canJoin = !x.myMembership && !held && !!role && canJoinCommunity(role, x.kind);
          const kindTone: PillTone = official ? 'attention' : isPrivate ? 'warn' : 'neutral';
          const kindLabel = official
            ? 'Official'
            : isPrivate
              ? `Private ${KIND_LABEL[x.kind].toLowerCase()}`
              : KIND_LABEL[x.kind];
          // Passed as an element, not a component made here, so a re-render doesn't remount it
          // (and reset the Events tab).
          const header = (
            <View style={styles.header}>
              <View style={[styles.cover, { paddingTop: barRoom, minHeight: COVER + barRoom }]}>
                <View style={[styles.coverArt, { top: barRoom }]} pointerEvents="none">
                  {isPrivate ? (
                    <Icon
                      name="lock"
                      size={COVER * 0.6}
                      strokeWidth={1.2}
                      color={alpha(theme.text.primary, 0.14)}
                    />
                  ) : (
                    <Text
                      variant="decor"
                      size="xl"
                      accessibilityElementsHidden
                      importantForAccessibility="no"
                      style={{ color: alpha(theme.text.primary, 0.1) }}
                    >
                      {x.kind === 'team_impact' ? 'TI' : monogram(x.name, x.kind === 'team')}
                    </Text>
                  )}
                </View>
                <View style={styles.coverText}>
                  <Pill label={kindLabel} tone={kindTone} caps={false} />
                  <CoverTitle name={x.name} />
                </View>
                <View style={styles.coverEdge}>
                  <LitEdge height={3} />
                </View>
              </View>

              <View style={styles.body}>
                <View style={styles.intro}>
                  <Text variant="body">{x.about}</Text>
                  <Text variant="small" color="muted">
                    {x.memberCount} members
                    {x.myMembership ? ` · joined ${shortDate(x.myMembership.joinedAt)}` : ''}
                  </Text>
                  {/* Staff see every held community; the note is for the one who made it. */}
                  {held && isCreator && <HeldNote what="community" />}
                </View>

                {(canPost || (userMade && x.myMembership && !isCreator)) && (
                  <View style={styles.buttons}>
                    {canPost && (
                      <Button
                        label="Post"
                        icon="plus"
                        size="sm"
                        stretch
                        onPress={() =>
                          router.push({ pathname: '/home/compose', params: { communityId: x.id } })
                        }
                      />
                    )}
                    {userMade && x.myMembership && !isCreator && (
                      <View style={styles.wide}>
                        <Button
                          label="Leave community"
                          variant="secondary"
                          size="sm"
                          stretch
                          onPress={leave}
                        />
                      </View>
                    )}
                  </View>
                )}
                {!canPost &&
                  canJoin &&
                  (userMade?.myJoinRequest ? (
                    <Button
                      label="Requested"
                      icon="clock"
                      variant="secondary"
                      disabled
                      onPress={() => undefined}
                    />
                  ) : (
                    <Button label={isPrivate ? 'Ask to join' : 'Join'} onPress={join} />
                  ))}
                {error && <ErrorText>{error}</ErrorText>}

                {x.kind === 'medical' && x.myMembership && (
                  <Info label="Who can see this" icon="lock">
                    Your membership is private. It never shows on your profile, in search or to
                    recruiters.
                  </Info>
                )}

                {isPrivate && !x.myMembership && (
                  <>
                    <Info label="Who can see this" icon="lock">
                      Private community. Posts and members are for members only;{' '}
                      {approver ?? 'the organiser'} approves new members.
                    </Info>
                    {userMade?.myJoinRequest && (
                      <StatusNote icon="clock" tone="warn">
                        You asked to join. {approver ?? 'The organiser'} will let you in.
                      </StatusNote>
                    )}
                  </>
                )}

                {isPrivate && isCreator && (
                  <JoinRequests communityId={x.id} onChange={() => community.reload()} />
                )}

                {x.kind === 'interest' &&
                  x.official &&
                  x.myMembership &&
                  (role === 'athlete' || role === 'alumni_athlete') && (
                    <Findable community={x} onChange={setOverride} />
                  )}
              </View>

              <UnderlineTabs
                label="Community sections"
                options={TABS}
                value={tab}
                onChange={setTab}
              />
              {tab === 'posts' && <RefreshError failure={posts.failure} onRetry={posts.refresh} />}
              {tab === 'events' && <CommunityEvents key={tabKey(x)} community={x} />}
              {tab === 'members' && <CommunityMembers key={tabKey(x)} community={x} />}
            </View>
          );
          const onPosts = tab === 'posts';
          // Posts are the list's rows (full width, split by hairlines as on Home), loaded a page
          // at a time; the Events and Members tabs live in the header, so on those the list has
          // no rows and asks for no pages.
          return (
            <Animated.FlatList
              onScroll={onScroll}
              scrollEventThrottle={16}
              data={onPosts && posts.state.status === 'ready' ? posts.state.data : []}
              keyExtractor={(p) => p.id}
              renderItem={({ item }) => (
                <PostCard post={item} showCommunity={false} onRemove={posts.remove} />
              )}
              ListHeaderComponent={header}
              ListEmptyComponent={
                onPosts ? (
                  <Async state={posts.state} loading={<FeedSkeleton />} onRetry={posts.refresh}>
                    {() => (
                      <View style={styles.empty}>
                        <Icon
                          name={x.myMembership ? 'bubble' : isPrivate ? 'lock' : 'people'}
                          size={44}
                          strokeWidth={1.5}
                          color={theme.text.muted}
                        />
                        <Text variant="display" size="sm" style={styles.center}>
                          {x.myMembership ? 'No posts yet' : 'No posts to show'}
                        </Text>
                        <Text variant="body" color="muted" style={styles.center}>
                          {x.myMembership
                            ? canPost
                              ? 'Start the conversation.'
                              : ''
                            : isPrivate
                              ? 'Posts show once you’re a member.'
                              : 'Join to see posts here.'}
                        </Text>
                      </View>
                    )}
                  </Async>
                ) : null
              }
              ListFooterComponent={
                onPosts ? (
                  <PageFooter
                    loading={posts.loadingMore}
                    failure={posts.failure}
                    caughtUp={posts.caughtUp}
                    onRetry={posts.retryMore}
                  />
                ) : null
              }
              onEndReached={onPosts ? posts.loadMore : undefined}
              refreshing={posts.refreshing}
              onRefresh={refresh}
              progressViewOffset={barRoom}
              contentContainerStyle={{ paddingBottom: spacing.xl + chromeInset }}
            />
          );
        }}
      </Async>
      {/* Pinned over the cover: back, and the flag for a community someone else made. */}
      <View
        pointerEvents="box-none"
        style={styles.pinned}
        onLayout={(e: LayoutChangeEvent) => setBarRoom(Math.round(e.nativeEvent.layout.height))}
      >
        <TopBar
          back="Back"
          right={
            reportable ? (
              <ReportButton quiet target={{ kind: 'community', id: loaded.id }} />
            ) : undefined
          }
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.ground },
  pinned: { position: 'absolute', left: 0, right: 0, top: 0 },
  header: { gap: spacing.md },
  cover: {
    justifyContent: 'flex-end',
    backgroundColor: t.stage.tile,
    overflow: 'hidden',
  },
  coverArt: { position: 'absolute', right: -spacing.sm },
  coverText: {
    gap: spacing.sm,
    alignItems: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
  },
  coverEdge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  body: { paddingHorizontal: spacing.md, gap: spacing.snug },
  intro: { gap: spacing.tight },
  panel: { padding: spacing.md, gap: spacing.snug },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  ruled: { borderTopWidth: 1, borderTopColor: t.hairline, paddingTop: spacing.snug },
  request: { gap: spacing.snug },
  buttons: { flexDirection: 'row', gap: spacing.snug },
  wide: { flex: 1.3, flexDirection: 'row' },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xl,
  },
  center: { textAlign: 'center' },
}));
