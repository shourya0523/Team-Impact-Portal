import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { isEventEnded, type CalendarEvent, type RsvpStatus } from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { HeldNote } from '@/components/activity';
import { monthDay, ROLE_LABEL } from '@/components/format';
import { blockable, ReportButton } from '@/components/Report';
import { Ticket } from '@/components/stage';
import { Async, ErrorText, Gutter, Screen, Segmented, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import {
  Icon,
  LitEdge,
  makeStyles,
  Pill,
  RingAvatar,
  Text,
  useStage,
  type IconName,
  type PillTone,
} from '@/ui';

const ANSWERS: { value: RsvpStatus; label: string }[] = [
  { value: 'going', label: 'Going' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'not_going', label: 'Can’t go' },
];

const STATUS: Record<RsvpStatus, { label: string; tone: PillTone }> = {
  going: { label: 'Going', tone: 'good' },
  maybe: { label: 'Maybe', tone: 'warn' },
  not_going: { label: 'Can’t go', tone: 'attention' },
};

const name = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`;
const leads = (role: string) => role === 'coach' || role === 'staff';

/** "Sat, Oct 17 · 1:00 PM – 3:00 PM"; an end on another day carries its own date. */
const when = (e: CalendarEvent) => {
  const s = monthDay(e.startsAt);
  const day = (d: typeof s) =>
    `${d.weekday}, ${d.month.charAt(0)}${d.month.slice(1).toLowerCase()} ${d.day}`;
  const start = `${day(s)} · ${s.time}`;
  if (!e.endsAt) return start;
  const end = monthDay(e.endsAt);
  return `${start} – ${day(end) === day(s) ? end.time : `${day(end)} · ${end.time}`}`;
};

/** "Home game vs Bates" in Tufts' community → TUFTS vs BATES; anything else keeps its title. */
const matchUp = (e: CalendarEvent) => {
  const m = e.title.match(/\bvs\.?\s+(.+)$/i);
  if (!m) return { title: e.title };
  return { home: e.community.name.split(' ')[0]!, away: m[1]!.trim() };
};

/** A detail line (mock-up `row`): an accent icon, the line, and an optional note under it. */
function Line({ icon, title, sub }: { icon: IconName; title: string; sub?: string | null }) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.line}>
      <Icon name={icon} size={24} color={stage.accent} />
      <View style={styles.grow}>
        <Text variant="title" weight="semibold">
          {title}
        </Text>
        {sub ? <Text color="muted">{sub}</Text> : null}
      </View>
    </View>
  );
}

/** The organizer's RSVP list (mock-up "WHO'S COMING · 14"). */
function Attendees({ eventId, ended }: { eventId: string; ended: boolean }) {
  const styles = useStyles();
  const stage = useStage();
  const { state } = useApi(() => api.attendees(eventId), [eventId]);
  return (
    <Async state={state}>
      {(list) => (
        <View>
          <Text variant="display" size="sm" style={styles.h2}>
            {ended ? 'Event RSVPs' : 'Who’s coming'} ·{' '}
            <Text
              variant="display"
              size="sm"
              accessibilityRole="none"
              style={{ color: stage.accent }}
            >
              {list.length}
            </Text>
          </Text>
          {list.map((a, i) => (
            <View key={a.user.id} style={[styles.person, i > 0 && styles.rule]}>
              <RingAvatar
                name={name(a.user)}
                uri={a.user.avatarUrl}
                lead={leads(a.user.role)}
                size={layout.avatar.md - spacing.xs}
              />
              <View style={styles.grow}>
                <Text variant="title" weight="semibold" numberOfLines={1}>
                  {name(a.user)}
                </Text>
                <Text color="muted">{ROLE_LABEL[a.user.role]}</Text>
              </View>
              <Pill label={STATUS[a.status].label} tone={STATUS[a.status].tone} />
            </View>
          ))}
        </View>
      )}
    </Async>
  );
}

/**
 * "/events/[id]": what, when, where, who made it (and their role), RSVP, and the organizer's list
 * (mock-up HfEvent). Anyone but the organizer can report the event from the top bar.
 */
export default function EventDetail() {
  const styles = useStyles();
  const stage = useStage();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useRole();
  const { state } = useApi(() => api.event(id), [id]);
  const [override, setOverride] = useState<CalendarEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answer = (status: RsvpStatus) => {
    setError(null);
    api.rsvp(id, status).then(setOverride, (e: unknown) => setError(describeError(e)));
  };

  const loaded = state.status === 'ready' ? (override ?? state.data) : null;
  const isHost = !!me && !!loaded && loaded.host.id === me.id;

  return (
    <Screen
      title={loaded?.title ?? 'Event'}
      back="Events"
      fallback="/events"
      hideTitle
      barRight={
        // Team Impact's own events in its own community are official: no report (PRD v2.4).
        loaded &&
        !isHost &&
        !(loaded.host.role === 'staff' && loaded.community.kind === 'team_impact') && (
          <ReportButton
            quiet
            target={{ kind: 'event', id: loaded.id }}
            author={blockable(loaded.host, loaded.community.kind)}
          />
        )
      }
    >
      <Async state={state}>
        {() => {
          const e = loaded!;
          const ended = isEventEnded(e);
          const held = e.moderation !== 'approved';
          const going = !ended && e.myRsvp === 'going';
          const eyebrow = when(e).toUpperCase();
          return (
            <>
              <View style={styles.hero}>
                <View style={styles.heroText}>
                  <Text variant="eyebrow" style={{ color: stage.accent }}>
                    {e.community.name}
                  </Text>
                  <Text variant="display" size="xl">
                    {e.title}
                  </Text>
                </View>
                <LitEdge height={3} />
              </View>
              {held && (
                <Gutter>
                  <HeldNote what="event" />
                </Gutter>
              )}
              <Gutter>
                <Ticket
                  eyebrow={eyebrow}
                  {...matchUp(e)}
                  torn={going}
                  accessibilityLabel={`${e.title}. ${when(e)}${going ? '. You’re going' : ''}`}
                />
              </Gutter>
              <View>
                <Line icon="calendar" title={when(e)} />
                <View style={styles.rule}>
                  <Line icon="pin" title={e.location} sub={e.details} />
                </View>
                <View style={[styles.person, styles.rule]}>
                  <RingAvatar
                    name={name(e.host)}
                    uri={e.host.avatarUrl}
                    lead={leads(e.host.role)}
                    size={layout.avatar.md}
                  />
                  <View style={styles.grow}>
                    <Text variant="title" weight="semibold">
                      {name(e.host)}
                    </Text>
                    <Text color="muted">Organizer · {ROLE_LABEL[e.host.role]}</Text>
                  </View>
                </View>
                <Text color="muted" style={styles.going}>
                  {e.goingCount} {ended ? 'said they were going' : 'going'}
                </Text>
              </View>
              {ended && (
                <Gutter>
                  <Text color="muted">This event has already happened.</Text>
                </Gutter>
              )}
              {!held && !ended && (
                <View style={styles.rsvp}>
                  <SectionLabel>Are you going?</SectionLabel>
                  <Gutter>
                    <Segmented
                      label="Your RSVP"
                      options={ANSWERS}
                      value={e.myRsvp ?? ('' as RsvpStatus)}
                      onChange={answer}
                    />
                    {error && <ErrorText>{error}</ErrorText>}
                  </Gutter>
                </View>
              )}
              {isHost && <Attendees eventId={e.id} ended={ended} />}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1 },
  hero: { gap: spacing.md },
  heroText: { paddingHorizontal: spacing.md, gap: spacing.xs },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  rule: { borderTopWidth: 1, borderTopColor: t.hairline },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  going: { paddingLeft: spacing.md + layout.avatar.md + spacing.snug },
  rsvp: { gap: spacing.sm },
  h2: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm },
}));
