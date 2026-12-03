import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { canCreateEventIn } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { FormActions, TopBar } from '@/components/feed/chrome';
import { IconField, WherePicker } from '@/components/feed/form';
import { TitleBlock } from '@/components/stage';
import { Async, ErrorText, Gutter, Screen, Info } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Input, Text } from '@/ui';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** A local date and time typed as `2026-11-01` and `18:30`, as an ISO instant; null if invalid. */
const toInstant = (date: string, time: string) => {
  if (!DATE.test(date.trim()) || !TIME.test(time.trim())) return null;
  const [h = '0', m = '0'] = time.trim().split(':');
  const d = new Date(`${date.trim()}T${h.padStart(2, '0')}:${m}:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * "/events/new": an event in one community, so team events stay inside the team. Parents and
 * teens can't create events. The event waits for review before members see it, and it always
 * shows who made it and their role. `?communityId=` preselects one. Mock-up HfEventNew.
 */
export default function CreateEvent() {
  const { role } = useRole();
  const params = useLocalSearchParams<{ communityId?: string }>();
  const { state } = useApi(() => api.communities());
  const [picked, setPicked] = useState<string | null>(params.communityId ?? null);
  const [form, setForm] = useState({
    title: '',
    date: '',
    start: '',
    end: '',
    location: '',
    details: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });

  return (
    <Screen title="New event" bar={<TopBar close fallback="/events" />}>
      <TitleBlock eyebrow="Events" title="New event" accent="event" />
      <Async state={state}>
        {(all) => {
          const options = role ? all.filter((x) => canCreateEventIn(role, x)) : [];
          const communityId =
            picked && options.some((x) => x.id === picked)
              ? picked
              : options.length === 1
                ? options[0]!.id
                : null;
          if (!role || role === 'parent' || role === 'teen') {
            return (
              <Gutter>
                <Text color="secondary">
                  You can RSVP to events in your communities, but creating them isn’t available for
                  your account.
                </Text>
              </Gutter>
            );
          }
          const submit = () => {
            const startsAt = toInstant(form.date, form.start);
            const endsAt = form.end.trim() ? toInstant(form.date, form.end) : undefined;
            if (!communityId) return setError('Pick a community.');
            if (!startsAt) return setError('Use a date like 2026-11-01 and a time like 18:30.');
            if (endsAt === null) return setError('Use an end time like 20:00.');
            setBusy(true);
            setError(null);
            api
              .createEvent(communityId, {
                title: form.title,
                location: form.location,
                startsAt,
                ...(endsAt ? { endsAt } : {}),
                ...(form.details.trim() ? { details: form.details } : {}),
              })
              .then(
                (e) => router.replace({ pathname: '/events/[id]', params: { id: e.id } }),
                (e: Error) => setError(e.message),
              )
              .finally(() => setBusy(false));
          };
          return (
            <>
              <Gutter gap="lg">
                <WherePicker
                  label="Where it’s shared"
                  options={options}
                  value={communityId}
                  onChange={setPicked}
                />
                <View style={styles.fields}>
                  <Input
                    label="Title"
                    value={form.title}
                    onChangeText={set('title')}
                    maxLength={120}
                  />
                  <IconField
                    icon="calendar"
                    label="Date"
                    value={form.date}
                    onChangeText={set('date')}
                    placeholder="2026-11-01"
                    autoCapitalize="none"
                  />
                  <View style={styles.row}>
                    <View style={styles.grow}>
                      <Input
                        label="Starts"
                        value={form.start}
                        onChangeText={set('start')}
                        placeholder="18:30"
                      />
                    </View>
                    <View style={styles.grow}>
                      <Input
                        label="Ends (optional)"
                        value={form.end}
                        onChangeText={set('end')}
                        placeholder="20:00"
                      />
                    </View>
                  </View>
                  <Text variant="small" color="muted">
                    Use a date like 2026-11-01 and a time like 18:30.
                  </Text>
                  <IconField
                    icon="pin"
                    label="Place"
                    value={form.location}
                    onChangeText={set('location')}
                    maxLength={200}
                  />
                  <Input
                    label="Details (optional)"
                    value={form.details}
                    onChangeText={set('details')}
                    multiline
                    numberOfLines={4}
                    maxLength={2000}
                    textAlignVertical="top"
                  />
                </View>
                <Info label="How you are protected" icon="shield">
                  Members see your name and role on the event. It’s checked before it appears.
                </Info>
                {error && <ErrorText>{error}</ErrorText>}
              </Gutter>
              <FormActions>
                <Button
                  label={busy ? 'Creating…' : 'Create event'}
                  disabled={busy || !form.title.trim() || !form.location.trim() || !communityId}
                  onPress={submit}
                />
              </FormActions>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.snug + spacing['2xs'] },
  row: { flexDirection: 'row', gap: spacing.snug },
  grow: { flex: 1 },
});
