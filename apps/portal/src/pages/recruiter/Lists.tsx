import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api';
import { Actions, Form, FormError, useAction } from '../../forms';
import { useSession } from '../../session';
import {
  Async,
  Button,
  formatDate,
  fullName,
  Input,
  InfoPill,
  PageHeader,
  Select,
  Drawer,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';
import { canManage, DeleteList } from './List';
import { LIST_COLORS } from './listColors';
import {
  type FilterValues,
  SearchFilterFields,
  toSearchFilters,
  useOfficialCommunities,
} from './SearchFilters';

/** R6: every list at the recruiter's company, shared with all their colleagues. */
export const ListsPage = () => {
  const { me } = useSession();
  const { state, reload } = useApi(() => api.lists());
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const communities = useOfficialCommunities(creating);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [color, setColor] = useState<string>(LIST_COLORS[0]!.value);
  const [filters, setFilters] = useState<FilterValues>({});
  const create = useAction();
  const remove = useAction();

  const submit = () => {
    const parsed = toSearchFilters(filters);
    if ('problem' in parsed) return create.setError(parsed.problem);
    return create.run(
      () =>
        api.createList({
          name,
          color,
          ...(note.trim() ? { note } : {}),
          filters: parsed.filters,
        }),
      () => {
        setCreating(false);
        setName('');
        setNote('');
        setFilters({});
        reload();
      },
    );
  };

  return (
    <>
      <PageHeader
        title="Lists"
        info={
          <InfoPill label="Shared lists">
            Every shortlist at your company. Colleagues see the same lists and notes.
          </InfoPill>
        }
        action={<Button label="New list" icon="plus" onClick={() => setCreating(true)} />}
      />
      <DeleteList
        list={deleting}
        busy={remove.busy}
        error={remove.error}
        onCancel={() => {
          remove.setError(null);
          setDeleting(null);
        }}
        onConfirm={(l) =>
          remove.run(
            () => api.deleteList(l.id),
            () => {
              setDeleting(null);
              reload();
            },
          )
        }
      />
      <Async state={state}>
        {(lists) => (
          <Table
            rows={lists}
            rowKey={(l) => l.id}
            empty="No lists yet. Create one with the filters it screens for."
            columns={[
              {
                header: 'List',
                cell: (l) => (
                  <span className="ti-cell-main">
                    {/* The list's own colour dot (runtime data, chosen by the recruiter). */}
                    <span aria-hidden="true" className="ti-dot" style={{ background: l.color }} />
                    <Link to={`/recruiter/lists/${l.id}`} className="ti-link ti-ellipsis">
                      {l.name}
                    </Link>
                  </span>
                ),
              },
              { header: 'Note', cell: (l) => l.note ?? '—' },
              { header: 'Owner', cell: (l) => (l.owner ? fullName(l.owner) : 'No owner') },
              { header: 'Athletes', cell: (l) => l.athleteCount, align: 'right', width: 96 },
              { header: 'Updated', cell: (l) => formatDate(l.updatedAt), width: 128 },
              {
                header: '',
                align: 'right',
                width: 120,
                cell: (l) =>
                  canManage(l, me?.id) ? (
                    <Button
                      label="Delete…"
                      variant="ghost"
                      size="sm"
                      disabled={remove.busy}
                      onClick={() => {
                        remove.setError(null);
                        setDeleting(l);
                      }}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </Async>
      <Drawer open={creating} title="New list" onClose={() => setCreating(false)}>
        <Form onSubmit={submit}>
          <Input
            label="Name"
            required
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="What it’s for (optional)"
            maxLength={300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Select label="Colour" value={color} onChange={(e) => setColor(e.target.value)}>
            {LIST_COLORS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <section className="ti-stack ti-hair-top ti-section" aria-label="Filters">
            <Text as="h3" weight="semibold">
              Filters
            </Text>
            <InfoPill label="What filters do">
              Quick review only shows athletes who match them. Leave a filter on Any to skip it; you
              can change them later.
            </InfoPill>
            <SearchFilterFields
              values={filters}
              communities={communities.state}
              onChange={(k, v) => setFilters((f) => ({ ...f, [k]: v }))}
            />
          </section>
          <FormError>{create.error}</FormError>
          <Actions end>
            <Button label="Cancel" variant="ghost" onClick={() => setCreating(false)} />
            <Button type="submit" label="Create list" disabled={create.busy} />
          </Actions>
        </Form>
      </Drawer>
    </>
  );
};
