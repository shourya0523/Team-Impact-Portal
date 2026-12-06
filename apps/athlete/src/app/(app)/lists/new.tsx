import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { RecruiterSearchFilters } from '@team-impact/contracts';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { ColorChoice, FiltersForm, LIST_COLORS } from '@/components/lists/kit';
import { ErrorText, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { Button, Input } from '@/ui';

/**
 * "/lists/new" (mock-up ListNew): a list is a screening pipeline (open community §6). Name, colour,
 * an optional note on what it's for, and the filters its deck screens by (editable later). With
 * `?then=review` (from Quick review) it opens the new list's deck; otherwise the list itself.
 */
export default function NewList() {
  const { then } = useLocalSearchParams<{ then?: string }>();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LIST_COLORS[0]!.value);
  const [note, setNote] = useState('');
  const [filters, setFilters] = useState<RecruiterSearchFilters>({});
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = () => {
    setBusy(true);
    setError(null);
    api.createList({ name: name.trim(), color, note: note.trim() || undefined, filters }).then(
      (list) =>
        then === 'review'
          ? router.replace(
              { pathname: '/review/deck/[id]', params: { id: list.id } },
              { withAnchor: true },
            )
          : router.replace({ pathname: '/lists/[id]', params: { id: list.id } }),
      (e: Error) => {
        setBusy(false);
        setError(describeError(e));
      },
    );
  };

  return (
    <Screen
      close
      eyebrow="Lists"
      title="New list"
      accent="list"
      footer={
        <Button
          label={busy ? 'Creating…' : then === 'review' ? 'Create and review' : 'Create list'}
          disabled={busy || !name.trim()}
          onPress={create}
        />
      }
    >
      <Gutter gap="snug">
        <Input
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={60}
          placeholder="Analyst class of 2027"
        />
        <SectionLabel inGutter>Colour</SectionLabel>
        <ColorChoice value={color} onChange={setColor} />
        <Input
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          maxLength={300}
          multiline
          placeholder="What it’s for: a role, a team or a hiring cycle"
        />
        <SectionLabel inGutter>Filters</SectionLabel>
        <FiltersForm
          value={filters}
          onChange={setFilters}
          classYearText={year}
          onClassYearText={setYear}
        />
        <Info label="Who sees this list">
          Everyone at your company sees the list, its note and who is on it. Athletes are never told
          they’re on a list, or that they were passed.
        </Info>
        {error && <ErrorText>{error}</ErrorText>}
      </Gutter>
    </Screen>
  );
}
