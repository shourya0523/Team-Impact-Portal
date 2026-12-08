import { router } from 'expo-router';
import { Image, Linking, Pressable, View } from 'react-native';
import type { Post } from '@team-impact/contracts';
import { alpha, colors, layout, radius, spacing } from '@team-impact/ui-tokens';
import { Rally } from '@/components/activity';
import { ROLE_LABEL, shortDate } from '@/components/format';
import { blockable, ReportButton, type ReportAction } from '@/components/Report';
import { useImageSource } from '@/hooks/useImageSource';
import { useRole } from '@/navigation/role';
import { monogram } from '@/theme';
import {
  Button,
  GlassPanel,
  gradient,
  Icon,
  LitBorder,
  LitEdge,
  Logo,
  makeStyles,
  Pill,
  RingAvatar,
  Text,
  useStage,
  useTheme,
} from '@/ui';

const TILE = layout.app.byline;
const SHORT_HEADLINE = 32;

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

/** Opens the post with its comments: a speech bubble and the count, no box (mock-up feed row). */
function CommentsButton({ post }: { post: Post }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/home/posts/[id]', params: { id: post.id } })}
      accessibilityRole="button"
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name="bubble" size={22} />
      <Text variant="body" weight="semibold">
        {plural(post.commentCount, 'comment')}
      </Text>
    </Pressable>
  );
}

/** No Report button on Team Impact's official posts (`Post.official`, never blockable) or your own. */
const reportable = (post: Post, myId: string | undefined) =>
  !post.official && post.author.id !== myId;

/** An announcement's first sentence is its headline; the rest is the body. */
const headline = (text: string) => {
  const m = text.match(/^(.+?[.!?])(\s+[\s\S]*)?$/);
  if (!m || m[1]!.length > 80) return { title: null, body: text };
  return { title: m[1]!, body: m[2]?.trim() || null };
};

/** Rally and comments under a post; recruiters only read (the API refuses their Rally). */
function Actions({ post, report }: { post: Post; report?: React.ReactNode }) {
  const styles = useStyles();
  const { role } = useRole();
  return (
    <View style={styles.actions}>
      {role !== 'recruiter' && <Rally post={post} plain />}
      {role !== 'recruiter' && <CommentsButton post={post} />}
      <View style={styles.grow} />
      {report}
    </View>
  );
}

/**
 * From Team Impact, not the staff member who wrote it (mock-up `announcement`): a lit-border panel
 * in navy with the logo, a headline in the display face with its last word in the pale accent,
 * then the rest.
 */
function Announcement({ post, onRemove }: { post: Post; onRemove?: Remove }) {
  const styles = useStyles();
  const theme = useTheme();
  const { me } = useRole();
  const { title, body } = headline(post.text);
  const words = title?.split(' ') ?? [];
  // Short headlines get the mock-up's 30; longer ones step down so they stay two lines.
  const size = (title?.length ?? 0) <= SHORT_HEADLINE ? 'md' : 'sm';
  return (
    <View style={styles.boxed}>
      <LitBorder fill={theme.stage.announce} contentStyle={styles.announcement}>
        <View style={styles.byline}>
          <Logo size="xs" variant="dark" />
          <View style={styles.grow}>
            <Text weight="semibold" color="onFill">
              Team IMPACT
            </Text>
            <Text variant="small" style={{ color: theme.stage.announceMuted }}>
              Announcement · {shortDate(post.createdAt)}
            </Text>
          </View>
          <Icon name="horn" size={24} color={theme.stage.announceAccent} />
        </View>
        {title && (
          <Text variant="display" size={size} color="onFill" accessibilityRole="none">
            {words.slice(0, -1).join(' ')}
            {words.length > 1 ? ' ' : ''}
            <Text
              variant="display"
              size={size}
              accessibilityRole="none"
              style={{ color: theme.stage.announceAccent }}
            >
              {words.at(-1)}
            </Text>
          </Text>
        )}
        {body && <Text color="onFill">{body}</Text>}
        <Actions
          post={post}
          report={
            reportable(post, me?.id) && (
              <ReportButton
                quiet
                target={{ kind: 'post', id: post.id }}
                onDone={(action) => onRemove?.(removedBy(post, action))}
              />
            )
          }
        />
      </LitBorder>
    </View>
  );
}

/** A job or internship (mock-up `opportunity`): a glass panel with the role, closing date, Apply. */
function Opportunity({
  post,
  report,
}: {
  post: Post & { kind: 'opportunity' };
  report: React.ReactNode;
}) {
  const styles = useStyles();
  const stage = useStage();
  const o = post.opportunity;
  return (
    <View style={styles.boxed}>
      <GlassPanel style={styles.opportunity}>
        <View style={styles.byline}>
          <View style={styles.company}>
            <Text variant="numeral" size="sm">
              {monogram(o.company.name)}
            </Text>
          </View>
          <View style={styles.grow}>
            <Text weight="semibold" numberOfLines={1}>
              {o.company.name}
            </Text>
            <Text variant="small" color="muted" numberOfLines={1}>
              Opportunity · {shortDate(post.createdAt)}
            </Text>
          </View>
          {report}
        </View>
        {post.moderation !== 'approved' && <Pill label="Waiting for review" tone="warn" />}
        <View style={styles.opportunityRow}>
          <Icon name="briefcase" size={24} color={stage.accent} />
          <View style={styles.grow}>
            <Text variant="title">{o.title}</Text>
            <Text variant="small" color="muted">
              {o.closesOn ? `Closes ${shortDate(o.closesOn)}` : 'Open'}
            </Text>
          </View>
        </View>
        <Button
          label="Apply"
          size="sm"
          accessibilityRole="link"
          onPress={() => Linking.openURL(o.link)}
        />
      </GlassPanel>
    </View>
  );
}

/**
 * One post as the home feed and community pages show it (mock-up feed row): a full-width row under
 * a hairline with the byline (ring avatar, name, role pill, where and when), a full-bleed photo
 * when there is one, the text, then Rally, comments and the report flag. `showCommunity` is off on
 * a community's own page, where naming the community again is noise. After a report or block,
 * `onRemove` gets which posts to drop from the list, so it updates on the device instead of
 * loading again.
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
  const { me } = useRole();
  const { source: photo, onError: onPhotoError } = useImageSource(post.imageUrl);
  if (post.kind === 'announcement') return <Announcement post={post} onRemove={onRemove} />;
  const report = reportable(post, me?.id) && (
    <ReportButton
      quiet
      target={{ kind: 'post', id: post.id }}
      author={blockable(post.author, post.community.kind)}
      onDone={(action) => onRemove?.(removedBy(post, action))}
    />
  );
  if (post.kind === 'opportunity') return <Opportunity post={post} report={report} />;
  const where = !showCommunity
    ? null
    : post.community.kind === 'team'
      ? `Team only · ${post.community.name}`
      : `in ${post.community.name}`;
  const name = `${post.author.firstName} ${post.author.lastName}`;
  const lead = post.author.role === 'coach' || post.author.role === 'staff';
  return (
    <View style={styles.row}>
      <View style={[styles.byline, styles.rowByline]}>
        <RingAvatar name={name} uri={post.author.avatarUrl} lead={lead} />
        <View style={styles.grow}>
          <View style={styles.nameRow}>
            <Text weight="semibold" numberOfLines={1} style={styles.shrink}>
              {name}
            </Text>
            {post.author.role !== 'athlete' && (
              <Pill label={ROLE_LABEL[post.author.role]} tone={lead ? 'attention' : 'neutral'} />
            )}
          </View>
          <View style={styles.meta}>
            {where && post.community.kind === 'team' && (
              <Icon name="lock" size={14} color={theme.text.muted} strokeWidth={2.4} />
            )}
            <Text variant="small" color="muted" numberOfLines={1} style={styles.shrink}>
              {where ? `${where} · ` : ''}
              {shortDate(post.createdAt)}
            </Text>
          </View>
        </View>
      </View>
      {photo && (
        <View style={styles.photo}>
          <Image
            source={{ uri: photo.uri, height: layout.app.photo }}
            onError={onPhotoError}
            style={styles.photoImage}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
            accessibilityLabel="Photo"
          />
          <View
            pointerEvents="none"
            style={[
              styles.photoShade,
              gradient(
                `linear-gradient(180deg, ${alpha(colors.black, 0)} 55%, ${theme.stage.shade} 100%)`,
              ),
            ]}
          />
          <View style={styles.photoEdge}>
            <LitEdge height={3} />
          </View>
        </View>
      )}
      <View style={[styles.body, photo && styles.bodyAfterPhoto]}>
        {post.moderation !== 'approved' && <Pill label="Waiting for review" tone="warn" />}
        {post.text ? <Text variant={photo ? 'body' : 'lead'}>{post.text}</Text> : null}
      </View>
      <Actions post={post} report={report} />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.7 },
  // Feed rows are full width, split by hairlines; only announcements and opportunities are boxed.
  row: { borderTopWidth: 1, borderTopColor: t.hairline },
  boxed: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  byline: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  rowByline: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug,
    paddingBottom: spacing.sm + spacing['2xs'],
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  photo: { height: layout.app.photo, backgroundColor: t.stage.tile },
  photoImage: { width: '100%', height: '100%' },
  photoShade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  photoEdge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  body: { paddingHorizontal: spacing.md, gap: spacing.sm },
  bodyAfterPhoto: { paddingTop: spacing.snug },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.xs,
  },
  action: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
  },
  announcement: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug + spacing['2xs'],
    paddingBottom: spacing.tight,
    gap: spacing.snug,
  },
  company: {
    width: TILE,
    height: TILE,
    borderRadius: radius.control,
    backgroundColor: t.stage.tile,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opportunity: { padding: spacing.md, gap: spacing.snug },
  opportunityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
}));
