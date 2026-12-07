import { useState } from 'react';
import { Image, Pressable, TextInput, View } from 'react-native';
import type { Comment, CommunityKind, Post } from '@team-impact/contracts';
import { alpha, colors, layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { HeldNote } from '@/components/activity';
import { ROLE_LABEL, shortDate } from '@/components/format';
import { blockable, ReportButton } from '@/components/Report';
import { useImageSource } from '@/hooks/useImageSource';
import { useRole } from '@/navigation/role';
import {
  Button,
  gradient,
  Icon,
  LitEdge,
  makeStyles,
  Pill,
  RingAvatar,
  Text,
  typeStyle,
  useTheme,
} from '@/ui';

/** The post page's pieces (mock-up HfPost): the post itself, a comment row and the comment bar. */

/** The mock-up's photo on the post page is shorter than the feed's full-bleed photo. */
const PHOTO = layout.app.photo - spacing['4xl'] - spacing.sm;

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const leads = (role: Post['author']['role']) => role === 'coach' || role === 'staff';

/**
 * The post at the top of its page: the byline (ring avatar, name, role and date), where it was
 * shared, the text, and a full-bleed photo with the lit edge under it. Announcements are from Team
 * Impact rather than the staff member, so they carry the announcement pill instead of a byline.
 */
export function PostHead({ post }: { post: Post }) {
  const styles = useStyles();
  const theme = useTheme();
  const { source: photo, onError: onPhotoError } = useImageSource(post.imageUrl);
  const held = post.moderation !== 'approved';
  return (
    <View style={styles.head}>
      <View style={styles.pad}>
        {post.kind === 'announcement' ? (
          <Pill label="Team IMPACT announcement" tone="attention" />
        ) : (
          <View style={styles.byline}>
            <RingAvatar
              name={fullName(post.author)}
              uri={post.author.avatarUrl}
              lead={leads(post.author.role)}
              size={layout.avatar.md}
            />
            <View style={styles.grow}>
              <Text variant="title" weight="semibold" numberOfLines={1}>
                {fullName(post.author)}
              </Text>
              <Text color="muted">
                {ROLE_LABEL[post.author.role]} · {shortDate(post.createdAt)}
              </Text>
            </View>
          </View>
        )}
        <Text color="muted">in {post.community.name}</Text>
        {held && <HeldNote what="post" />}
        <Text variant="lead" weight="medium">
          {post.kind === 'opportunity'
            ? `${post.opportunity.title} at ${post.opportunity.company.name}`
            : post.text}
        </Text>
      </View>
      {photo && (
        <View style={styles.photo}>
          <Image
            source={{ uri: photo.uri, height: PHOTO }}
            onError={onPhotoError}
            style={styles.photoImage}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
            accessibilityLabel="Photo with the post"
          />
          <View
            pointerEvents="none"
            style={[
              styles.fill,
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
    </View>
  );
}

/** The flag and its word, under the post (mock-up `post_actions`): opens the report screen. */
export function ReportLink({ onPress }: { onPress: () => void }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Report this post"
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name="flag" size={24} color={theme.text.muted} />
      <Text weight="semibold" color="muted">
        Report
      </Text>
    </Pressable>
  );
}

/** One comment (mock-up `comment`): a row under a hairline, the quiet flag at its end. */
export function CommentRow({
  c,
  where,
  onChanged,
}: {
  c: Comment;
  /** The post's community. */
  where: CommunityKind;
  onChanged: () => void;
}) {
  const styles = useStyles();
  const { me } = useRole();
  const name = fullName(c.author);
  return (
    <View style={styles.comment}>
      <RingAvatar
        name={name}
        uri={c.author.avatarUrl}
        lead={leads(c.author.role)}
        size={layout.app.byline}
      />
      <View style={styles.commentText}>
        <Text variant="small" numberOfLines={2}>
          <Text variant="small" weight="semibold">
            {name}
          </Text>
          <Text variant="small" color="muted">
            {' '}
            · {ROLE_LABEL[c.author.role]} · {shortDate(c.createdAt)}
          </Text>
        </Text>
        {c.moderation !== 'approved' && <Pill label="Waiting for review" tone="warn" />}
        <Text>{c.text}</Text>
      </View>
      {c.author.id !== me?.id && (
        <ReportButton
          quiet
          target={{ kind: 'comment', id: c.id }}
          author={blockable(c.author, where)}
          onDone={onChanged}
        />
      )}
    </View>
  );
}

/** The comment box (mock-up footer): one field and the Comment button beside it. */
export function CommentBar({
  busy,
  onSend,
}: {
  busy: boolean;
  /** Resolves true once the comment is in, so the field can clear. */
  onSend: (text: string) => Promise<boolean>;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [draft, setDraft] = useState('');
  const send = () => {
    if (!draft.trim() || busy) return;
    void onSend(draft).then((ok) => ok && setDraft(''));
  };
  return (
    <View style={styles.bar}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={send}
        accessibilityLabel="Add a comment"
        placeholder="Add a comment"
        placeholderTextColor={theme.field.placeholder}
        maxLength={1000}
        returnKeyType="send"
        style={styles.field}
      />
      <Button
        label={busy ? 'Sending…' : 'Comment'}
        disabled={busy || !draft.trim()}
        onPress={send}
      />
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  head: { gap: spacing.snug },
  pad: { paddingHorizontal: spacing.md, gap: spacing.sm },
  byline: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug },
  grow: { flex: 1 },
  photo: { height: PHOTO, backgroundColor: t.stage.tile },
  photoImage: { width: '100%', height: '100%' },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  photoEdge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  action: {
    minHeight: layout.minTouchTarget + spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  pressed: { opacity: 0.7 },
  comment: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + spacing['2xs'],
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.snug,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  commentText: { flex: 1, gap: spacing['2xs'], alignItems: 'flex-start' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + spacing['2xs'],
  },
  field: {
    ...typeStyle(typography.body),
    lineHeight: undefined,
    flex: 1,
    minWidth: 0,
    minHeight: layout.buttonHeight.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.field.border,
    backgroundColor: t.field.bg,
    color: t.text.primary,
  },
}));
