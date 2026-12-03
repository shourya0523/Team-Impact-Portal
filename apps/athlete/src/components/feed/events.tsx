import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { CalendarEvent } from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { fromNow, monthDay, ROLE_LABEL } from '@/components/format';
import { Segmented } from '@/components/ui';
import { Icon, LitBorder, makeStyles, Pill, Text, useStage, useTheme } from '@/ui';

/** The events tab's pieces (mock-up HfEvents): the next-up hero and the dated rows under it. */

export type Rsvp = Record<string, 'going' | 'not_going'>;

const DATE_TILE = layout.app.tile - spacing.xs;

const open = (e: CalendarEvent) => router.push({ pathname: '/events/[id]', params: { id: e.id } });

const byline = (e: CalendarEvent) =>
  `By ${e.host.firstName} ${e.host.lastName} · ${ROLE_LABEL[e.host.role]}`;

/**
 * The title in the display face with its second half in the accent: "HOME GAME *VS BATES*" for a
 * match, otherwise the last word.
 */
function HeroTitle({ title }: { title: string }) {
  const stage = useStage();
  const m = title.match(/^(.*?)(\bvs\.?\s+.+)$/i);
  const words = title.split(' ');
  const [plain, lit] = m
    ? [m[1]!, m[2]!]
    : [words.slice(0, -1).join(' ') + (words.length > 1 ? ' ' : ''), words.at(-1)!];
  return (
    <Text variant="display" size="lg" accessibilityRole="none">
      {plain}
      <Text variant="display" size="lg" accessibilityRole="none" style={{ color: stage.accent }}>
        {lit}
      </Text>
    </Text>
  );
}

/**
 * The next event (mock-up `hero`): a lit-border panel with the big day behind it, "Next up" and how
 * soon, the title, when and where, who's going and who made it, and your answer.
 */
export function NextUp({
  event,
  rsvp,
  setRsvp,
}: {
  event: CalendarEvent;
  rsvp: Rsvp;
  setRsvp: (r: Rsvp) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const d = monthDay(event.startsAt);
  const answer = rsvp[event.id] ?? event.myRsvp;
  const going = event.goingCount + (answer === 'going' && event.myRsvp !== 'going' ? 1 : 0);
  return (
    <LitBorder style={styles.hero} contentStyle={styles.heroIn}>
      <Text variant="decor" size="lg" style={[styles.heroDay, { color: theme.tint.pressed }]}>
        {d.day}
      </Text>
      <Pressable
        onPress={() => open(event)}
        accessibilityRole="button"
        accessibilityLabel={`Next up, ${fromNow(event.startsAt)}: ${event.title}`}
        style={styles.heroText}
      >
        <View style={styles.row}>
          <Pill label="Next up" tone="attention" caps={false} />
          <Text variant="small" weight="semibold" color="muted">
            {fromNow(event.startsAt)}
          </Text>
        </View>
        <HeroTitle title={event.title} />
        <Text weight="semibold">
          {d.weekday}, {d.month.charAt(0) + d.month.slice(1).toLowerCase()} {d.day} · {d.time}
        </Text>
        <View style={styles.place}>
          <Icon name="pin" size={18} color={theme.text.muted} />
          <Text color="muted" style={styles.grow} numberOfLines={1}>
            {event.location}
          </Text>
        </View>
        <Text color="muted">
          {going} going · {byline(event)}
        </Text>
      </Pressable>
      <Segmented
        label="Are you going?"
        value={answer === 'going' || answer === 'not_going' ? answer : ('' as 'going')}
        onChange={(v) => setRsvp({ ...rsvp, [event.id]: v })}
        options={[
          { value: 'going', label: 'Going' },
          { value: 'not_going', label: 'Can’t make it' },
        ]}
      />
    </LitBorder>
  );
}

/** The date as a tile: the month in the accent over the day in the jersey face. */
function DateTile({ iso }: { iso: string }) {
  const styles = useStyles();
  const stage = useStage();
  const d = monthDay(iso);
  return (
    <View style={styles.tile} accessibilityElementsHidden importantForAccessibility="no">
      <Text variant="eyebrow" style={{ color: stage.accent }}>
        {d.month}
      </Text>
      <Text variant="numeral" size="ticket">
        {d.day}
      </Text>
    </View>
  );
}

/** One event (mock-up `evrow`): full width under a hairline, a Going pill when you're going. */
export function EventRow({ event, going }: { event: CalendarEvent; going: boolean }) {
  const styles = useStyles();
  const theme = useTheme();
  const d = monthDay(event.startsAt);
  return (
    <Pressable
      onPress={() => open(event)}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${d.month} ${d.day}${going ? ', going' : ''}`}
      style={({ pressed }) => [styles.eventRow, pressed && { backgroundColor: theme.tint.pressed }]}
    >
      <DateTile iso={event.startsAt} />
      <View style={styles.eventText}>
        <Text variant="eyebrow" color="muted" numberOfLines={1}>
          {event.community.name}
        </Text>
        <Text variant="title" weight="semibold">
          {event.title}
        </Text>
        <Text variant="small" color="muted">
          {d.weekday} · {d.time} · {event.location}
        </Text>
        <Text variant="small" color="muted">
          {byline(event)} · {event.goingCount} going
        </Text>
      </View>
      {going && <Pill label="Going" tone="good" caps={false} style={styles.center} />}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  hero: { marginHorizontal: spacing.md },
  heroIn: { padding: spacing.md, gap: spacing.snug },
  heroDay: { position: 'absolute', right: spacing.sm, top: -spacing.lg },
  heroText: { gap: spacing.tight },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  place: { flexDirection: 'row', alignItems: 'center', gap: spacing.tight },
  grow: { flex: 1 },
  center: { alignSelf: 'center' },
  tile: { width: DATE_TILE, alignItems: 'center', gap: spacing['2xs'] },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug + spacing['2xs'],
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  eventText: { flex: 1, gap: spacing['2xs'] },
}));
