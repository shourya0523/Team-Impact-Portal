import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { RecruiterList, RecruiterSearchFilters } from '@team-impact/contracts';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { FiltersForm } from '@/components/lists/kit';
import { Async, ErrorText, FooterRow, Gutter, Info, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/ui';

/** The form, once the list has loaded: starts from its saved filters. */
function EditFilters({ list }: { list: RecruiterList }) {
  const [filters, setFilters] = useState<RecruiterSearchFilters>(list.filters);
  const [year, setYear] = useState(list.filters.classYear ? String(list.filters.classYear) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = (next: RecruiterSearchFilters) => {
    setBusy(true);
    setError(null);
    api.updateList(list.id, { filters: next }).then(
      () => router.back(),
      (e: Error) => {
        setBusy(false);
        setError(describeError(e));
      },
    );
  };

  return (
    <Screen
      close
      eyebrow={list.name}
      title="Edit filters"
      accent="filters"
      footer={
        <FooterRow>
          <Button
            label="Clear all"
            variant="secondary"
            stretch
            disabled={busy}
            onPress={() => {
              setFilters({});
              setYear('');
            }}
          />
          <Button
            label={busy ? 'Saving…' : 'Save filters'}
            stretch
            disabled={busy}
            onPress={() => save(filters)}
          />
        </FooterRow>
      }
    >
      <Gutter gap="snug">
        <FiltersForm
          value={filters}
          onChange={setFilters}
          classYearText={year}
          onClassYearText={setYear}
        />
        <Info label="What changes">
          The list’s deck shows only open cards that match. Athletes already saved stay on the list,
          and anyone you passed stays passed.
        </Info>
        {error && <ErrorText>{error}</ErrorText>}
      </Gutter>
    </Screen>
  );
}

/**
 * "/review/filters?listId=" (mock-up ReviewFilters): edit this list's filters (open community §6).
 * Class year, sport, division, region, major and, behind its flag, official communities. Only the
 * list's owner may change them; the API refuses anyone else.
 */
export default function ReviewFilters() {
  const { listId } = useLocalSearchParams<{ listId?: string }>();
  const { state, reload } = useApi(
    () => (listId ? api.list(listId) : Promise.reject(new Error('Pick a list first.'))),
    [listId],
  );
  if (state.status === 'ready') return <EditFilters list={state.data} />;
  return (
    <Screen close eyebrow="Quick review" title="Edit filters" accent="filters">
      <Async state={state} onRetry={reload}>
        {() => null}
      </Async>
    </Screen>
  );
}
