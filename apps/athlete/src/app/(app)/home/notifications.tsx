import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Notification, NotificationKind } from '@team-impact/contracts';
import { colors, layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { shortDate } from '@/components/format';
import { Async, EmptyState, Gutter, PageFooter, RefreshError, ScreenList } from '@/components/ui';
import { usePaged } from '@/hooks/usePaged';
import { Button, Icon, Text, type IconName, makeStyles, useTheme } from '@/ui';

const TILE = layout.avatar.md;
const DOT = 10;

const ICON: Record<NotificationKind, IconName> = {
  join_approved: 'check',
  reply: 'bubble',
  event: 'calendar',
  announcement: 'horn',
  warning: 'flag',
};

const open = (n: Notification) => {
  if (n.target.kind === 'post') {
    router.push({ pathname: '/home/posts/[id]', params: { id: n.target.id } });
  } else if (n.target.kind === 'event') {
    router.push({ pathname: '/events/[id]', params: { id: n.target.id } });
  } else {
    router.push({ pathname: '/me/communities/[id]', params: { id: n.target.id } });
  }
};

/** One notification (mock-up `notif`): a round icon, the line (bold while unread), when, a dot. */
function NotificationRow({ n, onPress }: { n: Notification; onPress: () => void }) {
  const styles = useStyles();
  const theme = useTheme();
  const announcement = n.kind === 'announcement';
  const iconColor = announcement
    ? colors.white
    : n.kind === 'join_approved'
      ? theme.stage.good
      : theme.text.primary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${n.text} ${shortDate(n.createdAt)}${n.read ? '' : ', unread'}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.tint.pressed }]}
    >
      <View style={[styles.tile, announcement && styles.tileAction]}>
        <Icon name={ICON[n.kind]} size={22} color={iconColor} />
      </View>
      <View style={styles.grow}>
        <Text weight={n.read ? 'regular' : 'semibold'} numberOfLines={3}>
          {n.text}
        </Text>
        <Text color="muted">{shortDate(n.createdAt)}</Text>
      </View>
      <View style={[styles.dot, !n.read && styles.dotOn]} />
    </Pressable>
  );
}

/**
 * "/home/notifications": join approvals, replies to your posts, events in your communities and
 * Team Impact announcements, newest first (mock-up HfNotifications). Which kinds arrive follows
 * your notification settings.
 */
export default function Notifications() {
  // `unreadCount` counts every page, so it's kept from whichever page came back last.
  const [unread, setUnread] = useState(0);
  const list = usePaged((cursor) =>
    api.notifications(cursor).then((page) => {
      setUnread(page.unreadCount);
      return page;
    }),
  );

  const tap = (n: Notification) => {
    if (!n.read) void api.markNotificationsRead([n.id]).then(list.refresh);
    open(n);
  };

  return (
    <ScreenList
      back="Home"
      fallback="/home"
      eyebrow="Home"
      title="Notifications"
      accent
      barRight={
        unread > 0 ? (
          <Button
            label="Mark all read"
            variant="ghost"
            size="sm"
            icon="check"
            onPress={() => void api.markNotificationsRead().then(list.refresh)}
          />
        ) : undefined
      }
      top={<RefreshError failure={list.failure} onRetry={list.refresh} />}
      data={list.state.status === 'ready' ? list.state.data : []}
      renderItem={(n) => <NotificationRow n={n} onPress={() => tap(n)} />}
      bleed
      onEndReached={list.loadMore}
      refreshing={list.refreshing}
      onRefresh={list.refresh}
      empty={
        <Async state={list.state} onRetry={list.refresh}>
          {() => (
            <Gutter>
              <EmptyState title="All caught up">
                Replies, approvals, events and announcements show up here.
              </EmptyState>
            </Gutter>
          )}
        </Async>
      }
      footer={
        <>
          <PageFooter
            loading={list.loadingMore}
            failure={list.failure}
            caughtUp={list.caughtUp}
            onRetry={list.retryMore}
          />
          <Gutter>
            <Button
              label="Notification settings"
              variant="secondary"
              onPress={() => router.push('/me/safety')}
            />
          </Gutter>
        </>
      }
    />
  );
}

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug + spacing['2xs'],
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  grow: { flex: 1, gap: spacing['2xs'] },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: TILE / 2,
    backgroundColor: t.stage.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileAction: { backgroundColor: colors.action },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  dotOn: { backgroundColor: colors.action },
}));
