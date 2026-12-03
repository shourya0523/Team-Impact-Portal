import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Community, Post } from '@team-impact/contracts';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { KIND_LABEL } from '@/components/format';
import { Chip } from '@/components/ui';
import { Icon, Text, makeStyles, useTheme } from '@/ui';

/**
 * Rally, the platform's reaction. Optimistic: the count moves at once and settles on the API's
 * answer. Held posts can't be rallied, so the button is off for them.
 */
export function Rally({
  post,
  onChange,
  plain,
}: {
  post: Post;
  onChange?: (p: Post) => void;
  /** The feed row's style (mock-up): a horn, "Rally ·" and the count in the jersey face, no box. */
  plain?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const [state, setState] = useState({ on: post.likedByMe, count: post.likeCount });
  const held = post.moderation !== 'approved';
  const toggle = () => {
    const on = !state.on;
    setState({ on, count: state.count + (on ? 1 : -1) });
    (on ? api.rally(post.id) : api.unrally(post.id)).then(
      (p) => {
        setState({ on: p.likedByMe, count: p.likeCount });
        onChange?.(p);
      },
      () => setState({ on: post.likedByMe, count: post.likeCount }),
    );
  };
  return (
    <Pressable
      onPress={toggle}
      disabled={held}
      accessibilityRole="button"
      accessibilityLabel={`Rally, ${state.count}`}
      accessibilityState={{ selected: state.on, disabled: held }}
      style={[
        plain ? styles.plainAction : styles.action,
        !plain && state.on ? styles.rallied : null,
        held && styles.disabled,
      ]}
    >
      {plain ? (
        <>
          <Icon
            name="horn"
            size={26}
            color={state.on ? theme.stage.accent : theme.text.primary}
            filled={state.on}
          />
          <Text
            variant="body"
            weight="semibold"
            style={state.on ? { color: theme.stage.accent } : null}
          >
            Rally ·{' '}
            <Text
              variant="numeral"
              size="count"
              style={state.on ? { color: theme.stage.accent } : null}
            >
              {state.count}
            </Text>
          </Text>
        </>
      ) : (
        <>
          <Icon
            name="heart"
            size={16}
            color={state.on ? theme.attention.text : theme.text.primary}
            filled={state.on}
          />
          <Text variant="small" weight="semibold" color={state.on ? 'attention' : 'ink'}>
            Rally · {state.count}
          </Text>
        </>
      )}
    </Pressable>
  );
}

/** Pick one community from `options`; the label says where the post or event will be seen. */
export function CommunityPicker({
  options,
  value,
  onChange,
}: {
  options: Community[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  if (!options.length) {
    return (
      <Text variant="small" color="secondary">
        Join a community first, then you can share there.
      </Text>
    );
  }
  const chosen = options.find((x) => x.id === value);
  return (
    <View style={styles.picker}>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Community">
        {options.map((x) => (
          <Chip
            key={x.id}
            label={x.kind === 'team_impact' ? 'Team Impact' : x.name}
            selected={x.id === value}
            onPress={() => onChange(x.id)}
          />
        ))}
      </View>
      {chosen && (
        <View style={styles.where}>
          <Icon
            name={chosen.kind === 'team' || isPrivate(chosen) ? 'lock' : 'people'}
            size={14}
            color={theme.text.secondary}
          />
          <Text variant="caption" weight="medium" color="secondary">
            {seenBy(chosen)}
          </Text>
        </View>
      )}
    </View>
  );
}

const isPrivate = (x: Community) => (x.kind === 'interest' || x.kind === 'medical') && x.private;

/** Who will see what's shared in `x`. */
export const seenBy = (x: Community) => {
  if (x.kind === 'team') return 'Only your team and its families see this.';
  if (x.kind === 'team_impact') return 'Everyone on Team Impact sees this.';
  if (isPrivate(x))
    return `Only members of this private ${KIND_LABEL[x.kind].toLowerCase()} community see this.`;
  return `Members of ${x.name} see this.`;
};

/** "Waiting for review" banner for the author's own held post, comment or event. */
export function HeldNote({ what }: { what: string }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.held} accessibilityRole="alert">
      <Icon name="shield" size={16} color={theme.attention.text} />
      <Text variant="small" weight="medium" color="attention" style={styles.grow}>
        Waiting for review. Only you can see this {what} until Team Impact checks it.
      </Text>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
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
  plainAction: {
    minHeight: layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.tight,
  },
  rallied: { backgroundColor: t.attention.tint, borderColor: t.attention.tint },
  disabled: { opacity: 0.4 },
  picker: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  where: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  held: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.control,
    backgroundColor: t.attention.tint,
  },
  grow: { flex: 1 },
}));
