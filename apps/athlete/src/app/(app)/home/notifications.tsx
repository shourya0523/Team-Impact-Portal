import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { Notification, NotificationKind } from '@team-impact/contracts';
import { colors, layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { TopBar } from '@/components/feed/chrome';
import { shortDate } from '@/components/format';
import { TitleBlock } from '@/components/stage';
import { Async, EmptyState, Gutter, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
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
  const styles = useStyles();
  const { state, reload } = useApi(() => api.notifications());

  const tap = (n: Notification) => {
    if (!n.read) void api.markNotificationsRead([n.id]).then(reload);
    open(n);
  };

  return (
    <Screen
      title="Notifications"
      bar={
        <TopBar
          back="Home"
          fallback="/home"
          right={
            state.status === 'ready' && state.data.unreadCount > 0 ? (
              <Button
                label="Mark all read"
                variant="ghost"
                size="sm"
                icon="check"
                onPress={() => void api.markNotificationsRead().then(reload)}
              />
            ) : undefined
          }
        />
      }
    >
      <TitleBlock eyebrow="Home" title="Notifications" accent="Notifications" />
      <Async state={state}>
        {(list) =>
          list.items.length ? (
            <View style={styles.list}>
              {list.items.map((n) => (
                <NotificationRow key={n.id} n={n} onPress={() => tap(n)} />
              ))}
            </View>
          ) : (
            <Gutter>
              <EmptyState title="All caught up">
                Replies, approvals, events and announcements show up here.
              </EmptyState>
            </Gutter>
          )
        }
      </Async>
      <Gutter>
        <Button
          label="Notification settings"
          variant="secondary"
          onPress={() => router.push('/me/safety')}
        />
      </Gutter>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  list: { marginBottom: spacing.sm },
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
