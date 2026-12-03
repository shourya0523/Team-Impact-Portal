import { router } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';
import type { Post } from '@team-impact/contracts';
import { colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { Rally } from '@/components/activity';
import { ROLE_LABEL, shortDate } from '@/components/format';
import { blockable, ReportButton, type ReportAction } from '@/components/Report';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import { Avatar, Pill, Card, Icon, Text, makeStyles, useTheme } from '@/ui';

const TILE = 40;

/**
 * The posts a report or block takes out of a list: a report hides that one post for you, a block
 * everything its author wrote (the API hides both from then on, so a reload agrees).
 */
const removedBy =
  (post: Post, action: ReportAction) =>
  (p: Post): boolean =>
    action === 'block' ? p.author.id === post.author.id : p.id === post.id;

type Remove = (drop: (p: Post) => boolean) => void;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Opens the post with its comments. */
function CommentsButton({ post }: { post: Post }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/home/posts/[id]', params: { id: post.id } })}
      accessibilityRole="button"
      style={styles.action}
    >
      <Icon name="bubble" size={16} color={theme.text.primary} />
      <Text variant="small" weight="semibold">
        {plural(post.commentCount, 'comment')}
      </Text>
    </Pressable>
  );
}

/** No Report button on Team Impact's official posts (`Post.official`, never blockable) or your own. */
const reportable = (post: Post, myId: string | undefined) =>
  !post.official && post.author.id !== myId;

/** From Team Impact, not the staff member who wrote it. */
function Announcement({ post, onRemove }: { post: Post; onRemove?: Remove }) {
  const styles = useStyles();
  const { role, me } = useRole();
  return (
    <View style={styles.announcement}>
      <View style={styles.byline}>
        <View style={styles.megaphone}>
          <Icon name="horn" size={18} color={colors.white} />
        </View>
        <View style={styles.grow}>
          <Text weight="semibold" color="onFill">
            Team IMPACT
          </Text>
          <Text variant="caption" weight="medium" color="onFillMuted">
            Announcement · {shortDate(post.createdAt)}
          </Text>
        </View>
        {reportable(post, me?.id) && (
          <ReportButton
            target={{ kind: 'post', id: post.id }}
            onDone={(action) => onRemove?.(removedBy(post, action))}
          />
        )}
      </View>
      <Text
        variant="display"
        size="xs"
        color="onFill"
        accessibilityRole="none"
        style={styles.mixedCase}
      >
        {post.text}
      </Text>
      <View style={styles.actions}>
        {role !== 'recruiter' && <Rally post={post} />}
        {role !== 'recruiter' && <CommentsButton post={post} />}
      </View>
    </View>
  );
}

/**
 * One post as the home feed and community pages show it: author, where and when, report and
 * block, rally and comments. `showCommunity` is off on a community's own page, where naming the
 * community again is noise. After a report or block, `onRemove` gets which posts to drop from the
 * list, so it updates on the device instead of loading again.
 */
export function PostCard({
  post,
  showCommunity = true,
  onRemove,
}: {
  post: Post;
  showCommunity?: boolean;
  onRemove?: Remove;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const { role, me } = useRole();
  if (post.kind === 'announcement') return <Announcement post={post} onRemove={onRemove} />;
  const where = !showCommunity
    ? null
    : post.community.kind === 'team'
      ? `Team only · ${post.community.name}`
      : `in ${post.community.name}`;
  return (
    <Card>
      <View style={styles.byline}>
        {post.kind === 'opportunity' ? (
          <View style={styles.company}>
            <Text variant="small" weight="semibold" color="onFill">
              {monogram(post.opportunity.company.name)}
            </Text>
          </View>
        ) : (
          <Avatar
            name={`${post.author.firstName} ${post.author.lastName}`}
            role={post.author.role}
          />
        )}
        <View style={styles.bylineText}>
          <View style={styles.nameRow}>
            <Text weight="semibold">
              {post.kind === 'opportunity'
                ? post.opportunity.company.name
                : `${post.author.firstName} ${post.author.lastName}`}
            </Text>
            {post.kind === 'post' && post.author.role !== 'athlete' && (
              <Pill label={ROLE_LABEL[post.author.role]} />
            )}
          </View>
          <View style={styles.meta}>
            {where && post.community.kind === 'team' && (
              <Icon name="lock" size={12} color={theme.text.muted} strokeWidth={2.4} />
            )}
            <Text variant="caption" weight="medium" color="muted" numberOfLines={1}>
              {post.kind === 'opportunity' ? 'Opportunity · ' : ''}
              {where ? `${where} · ` : ''}
              {shortDate(post.createdAt)}
            </Text>
          </View>
        </View>
        {reportable(post, me?.id) && (
          <ReportButton
            target={{ kind: 'post', id: post.id }}
            author={blockable(post.author, post.community.kind)}
            onDone={(action) => onRemove?.(removedBy(post, action))}
          />
        )}
      </View>
      {post.moderation !== 'approved' && <Pill label="Waiting for review" tone="attention" />}
      {post.kind === 'opportunity' ? (
        <View style={styles.opportunity}>
          <View style={styles.briefcase}>
            <Icon name="briefcase" size={20} color={colors.role.recruiter} />
          </View>
          <View style={styles.grow}>
            <Text variant="display" size="xs" accessibilityRole="none">
              {post.opportunity.title}
            </Text>
            <Text variant="caption" weight="medium" color="muted">
              {post.opportunity.closesOn
                ? `Closes ${shortDate(post.opportunity.closesOn)}`
                : 'Open'}
            </Text>
          </View>
          <Pressable
            onPress={() => Linking.openURL(post.opportunity.link)}
            accessibilityRole="link"
            style={styles.apply}
          >
            <Text variant="small" weight="semibold" color="onFill">
              Apply
            </Text>
          </Pressable>
        </View>
      ) : (
        <Text variant="lead">{post.text}</Text>
      )}
      <View style={styles.actions}>
        {/* Recruiters only read: the API refuses their Rally, and the post page sits under the Home
            tab, which they don't have. */}
        {role !== 'recruiter' && <Rally post={post} />}
        {role !== 'recruiter' && <CommentsButton post={post} />}
      </View>
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  byline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bylineText: { flex: 1, gap: spacing.xs },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.sm },
  grow: { flex: 1 },
  // Announcements are sentences: condensed display face, but not shouted in caps.
  mixedCase: { textTransform: 'none' },
  announcement: {
    backgroundColor: colors.brand,
    borderRadius: radius.box,
    padding: spacing.md,
    gap: spacing.md,
  },
  megaphone: {
    width: TILE,
    height: TILE,
    borderRadius: radius.tag,
    backgroundColor: colors.action,
    alignItems: 'center',
    justifyContent: 'center',
  },
  company: {
    width: TILE,
    height: TILE,
    borderRadius: radius.tag,
    backgroundColor: colors.role.recruiter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opportunity: {
    borderRadius: radius.box,
    backgroundColor: t.ground,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  briefcase: {
    width: TILE,
    height: TILE,
    borderRadius: radius.control,
    backgroundColor: t.glass.dark.top,
    borderWidth: 1,
    borderColor: t.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  apply: {
    minHeight: layout.buttonHeight.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    backgroundColor: colors.action,
    justifyContent: 'center',
  },
  action: {
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.hairline,
    backgroundColor: t.glass.dark.top,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
}));
