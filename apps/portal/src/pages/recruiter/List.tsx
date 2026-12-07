import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type {
  Community,
  RecruiterList,
  RecruiterListDetail,
  RecruiterListEntry,
} from '@team-impact/contracts';
import { api } from '../../api';
import { Actions, Form, FormError, Textarea, useAction } from '../../forms';
import { useSession } from '../../session';
import {
  Async,
  Confirm,
  Button,
  CardThumb,
  formatDate,
  fullName,
  Drawer,
  Icon,
  InfoPill,
  Input,
  PageHeader,
  Pill,
  Table,
  Text,
} from '../../ui';
import { type Loadable, useApi } from '../../useApi';
import { AlumPill } from './AlumPill';
import {
  describeFilters,
  type FilterValues,
  SearchFilterFields,
  toFilterValues,
  toSearchFilters,
  useOfficialCommunities,
} from './SearchFilters';

type Available = Extract<RecruiterListEntry, { available: true }>;

type Open =
  | { kind: 'rename' }
  | { kind: 'filters' }
  | { kind: 'delete' }
  | { kind: 'note'; entry: Available }
  | { kind: 'remove'; entry: RecruiterListEntry }
  | null;

/** The owner renames, refilters and deletes a list; once they've left, anyone at the company can. */
export const canManage = (list: RecruiterList, meId: string | undefined) =>
  list.owner === null || list.owner.id === meId;

/** Rename the list and say what it's for. */
const ListSettings = ({ list, onDone }: { list: RecruiterListDetail; onDone: () => void }) => {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(list.name);
  const [note, setNote] = useState(list.note ?? '');
  return (
    <Form onSubmit={() => run(() => api.updateList(list.id, { name, note: note || null }), onDone)}>
      <Input
        label="Name"
        required
        maxLength={60}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Input
        label="What it’s for"
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <FormError>{error}</FormError>
      <Button type="submit" label="Save" disabled={busy} />
    </Form>
  );
};

/** Change what the list screens for. Saving replaces its filters as a whole. */
const ListFilters = ({
  list,
  communities,
  onDone,
}: {
  list: RecruiterListDetail;
  communities: Loadable<Community[]>;
  onDone: () => void;
}) => {
  const { busy, error, setError, run } = useAction();
  const [values, setValues] = useState<FilterValues>(() => toFilterValues(list.filters));
  const submit = () => {
    const parsed = toSearchFilters(values);
    if ('problem' in parsed) return setError(parsed.problem);
    return run(() => api.updateList(list.id, { filters: parsed.filters }), onDone);
  };
  return (
    <Form onSubmit={submit}>
      <InfoPill label="What filters do">
        Quick review only shows athletes who match them. Athletes already on the list stay on it.
      </InfoPill>
      <SearchFilterFields
        values={values}
        communities={communities}
        onChange={(k, v) => setValues((f) => ({ ...f, [k]: v }))}
      />
      <FormError>{error}</FormError>
      <Actions end>
        <Button label="Clear all" variant="ghost" onClick={() => setValues({})} />
        <Button type="submit" label="Save filters" disabled={busy} />
      </Actions>
    </Form>
  );
};

/** The list's saved filters, one pill each. */
const FilterSummary = ({
  list,
  communities,
}: {
  list: RecruiterListDetail;
  communities: Community[];
}) => {
  const lines = describeFilters(list.filters, communities);
  return (
    <section className="ti-row" aria-label="List filters">
      <Text as="span" weight="semibold" color="secondary">
        Filters
      </Text>
      {lines.length === 0 ? (
        <Text as="span" color="muted">
          None: every athlete open to recruiting.
        </Text>
      ) : (
        lines.map((l) => <Pill key={l.key} label={`${l.label}: ${l.value}`} />)
      )}
    </section>
  );
};

/** A company-wide note on one athlete; every colleague sees it, the athlete never does. */
const NoteForm = ({
  listId,
  entry,
  onDone,
}: {
  listId: string;
  entry: Available;
  onDone: () => void;
}) => {
  const { busy, error, run } = useAction();
  const [text, setText] = useState('');
  return (
    <Form onSubmit={() => run(() => api.setNote(listId, entry.card.athleteId, text), onDone)}>
      {entry.latestNote && (
        <Input label="Latest note" value={entry.latestNote.text} readOnly disabled />
      )}
      <Textarea
        label="New note"
        required
        maxLength={2000}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <FormError>{error}</FormError>
      <Button type="submit" label="Save note" disabled={busy} />
    </Form>
  );
};

/** The one "delete this list?" question, asked from the lists table and from the list itself. */
export const DeleteList = ({
  list,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  list: Pick<RecruiterList, 'id' | 'name'> | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (list: Pick<RecruiterList, 'id' | 'name'>) => void;
}) => (
  <Confirm
    open={!!list}
    title={`Delete ${list?.name ?? 'list'}?`}
    confirmLabel="Delete list"
    busy={busy}
    error={error}
    effects={[
      { tone: 'lose', icon: 'trash', text: 'The list is deleted for everyone at your company.' },
      { tone: 'keep', text: 'Notes on its athletes are kept.' },
    ]}
    onCancel={onCancel}
    onConfirm={() => list && onConfirm(list)}
  />
);

/**
 * R6: one list's filters and athletes, who added them, and the company's latest note on each. Athletes who've
 * left the employer portal show as "no longer available", with nothing about who they were.
 */
export const ListPage = () => {
  const { id = '' } = useParams();
  const { me } = useSession();
  const navigate = useNavigate();
  const { state, reload } = useApi(() => api.list(id), [id]);
  const communities = useOfficialCommunities();
  const [open, setOpen] = useState<Open>(null);
  const action = useAction();
  const cancel = () => {
    action.setError(null);
    setOpen(null);
  };
  const done = () => {
    setOpen(null);
    reload();
  };

  return (
    <>
      <Link to="/recruiter/lists" className="ti-link ti-back">
        <Icon name="back" size={14} />
        All lists
      </Link>
      <Async state={state}>
        {(list) => {
          const manage = canManage(list, me?.id);
          return (
            <>
              <PageHeader
                title={list.name}
                info={
                  <InfoPill label="About this list">
                    {`${list.note ?? 'No note'} · Owner ${
                      list.owner ? fullName(list.owner) : 'none'
                    } · Everyone at your company sees this list`}
                  </InfoPill>
                }
                action={
                  manage && (
                    <Actions>
                      <Button
                        label="Edit filters"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpen({ kind: 'filters' })}
                      />
                      <Button
                        label="Rename"
                        variant="ghost"
                        size="sm"
                        onClick={() => setOpen({ kind: 'rename' })}
                      />
                      <Button
                        label="Delete list…"
                        variant="ghost"
                        size="sm"
                        disabled={action.busy}
                        onClick={() => {
                          action.setError(null);
                          setOpen({ kind: 'delete' });
                        }}
                      />
                    </Actions>
                  )
                }
              />
              <FilterSummary
                list={list}
                communities={communities.state.status === 'ready' ? communities.state.data : []}
              />
              <Table
                rows={list.entries}
                rowKey={(e) => e.id}
                empty="No athletes on this list yet. Save them from search or their card."
                columns={[
                  {
                    header: 'Athlete',
                    cell: (e) =>
                      e.available ? (
                        <span className="ti-cell-main">
                          <CardThumb
                            photoUrl={e.card.photoUrl}
                            number={e.card.jerseyNumber}
                            name={fullName(e.card)}
                            teamColor={e.card.team?.color}
                          />
                          <Link
                            to={`/recruiter/athletes/${e.card.athleteId}`}
                            className="ti-link ti-ellipsis"
                          >
                            {fullName(e.card)}
                          </Link>
                          {e.card.alumni && <AlumPill />}
                        </span>
                      ) : (
                        <span className="ti-color--secondary">No longer available</span>
                      ),
                  },
                  {
                    header: 'Team',
                    width: 140,
                    cell: (e) => (e.available ? (e.card.team?.name ?? '—') : '—'),
                  },
                  {
                    header: 'Major',
                    width: 120,
                    cell: (e) => (e.available ? (e.card.major ?? '—') : '—'),
                  },
                  {
                    header: 'Added',
                    width: 200,
                    cell: (e) =>
                      `${e.addedBy ? fullName(e.addedBy) : 'A former colleague'}, ${formatDate(e.addedAt)}`,
                  },
                  {
                    header: 'Latest note',
                    cell: (e) => (e.available ? (e.latestNote?.text ?? '—') : '—'),
                    width: '22%',
                  },
                  {
                    header: 'Actions',
                    align: 'right',
                    width: 160,
                    cell: (e) => (
                      <Actions end>
                        {e.available && (
                          <Button
                            label="Note"
                            variant="ghost"
                            size="sm"
                            onClick={() => setOpen({ kind: 'note', entry: e })}
                          />
                        )}
                        <Button
                          label="Remove…"
                          variant="secondary"
                          size="sm"
                          disabled={action.busy}
                          onClick={() => {
                            action.setError(null);
                            setOpen({ kind: 'remove', entry: e });
                          }}
                        />
                      </Actions>
                    ),
                  },
                ]}
              />
              <Drawer
                open={open?.kind === 'rename'}
                title="Rename list"
                onClose={() => setOpen(null)}
              >
                {open?.kind === 'rename' && <ListSettings list={list} onDone={done} />}
              </Drawer>
              <Drawer
                open={open?.kind === 'filters'}
                title="Edit filters"
                onClose={() => setOpen(null)}
              >
                {open?.kind === 'filters' && (
                  <ListFilters list={list} communities={communities.state} onDone={done} />
                )}
              </Drawer>
              <DeleteList
                list={open?.kind === 'delete' ? list : null}
                busy={action.busy}
                error={action.error}
                onCancel={cancel}
                onConfirm={() =>
                  action.run(
                    () => api.deleteList(list.id),
                    () => navigate('/recruiter/lists'),
                  )
                }
              />
              {/* The list is shared with the whole company, so taking someone off asks first. */}
              <Confirm
                open={open?.kind === 'remove'}
                title={
                  open?.kind === 'remove' && open.entry.available
                    ? `Remove ${fullName(open.entry.card)} from ${list.name}?`
                    : `Remove from ${list.name}?`
                }
                confirmLabel="Remove"
                busy={action.busy}
                error={action.error}
                effects={[
                  {
                    tone: 'lose',
                    text:
                      open?.kind === 'remove' && open.entry.available
                        ? `${fullName(open.entry.card)} comes off this list for everyone at your company.`
                        : 'This entry comes off the list for everyone at your company.',
                  },
                  { tone: 'note', text: 'Other lists aren’t changed.' },
                ]}
                onCancel={cancel}
                onConfirm={() =>
                  open?.kind === 'remove' &&
                  action.run(() => api.removeFromList(list.id, open.entry.id), done)
                }
              />
              <Drawer
                open={open?.kind === 'note'}
                title={open?.kind === 'note' ? `Note on ${fullName(open.entry.card)}` : 'Note'}
                onClose={() => setOpen(null)}
              >
                {open?.kind === 'note' && (
                  <NoteForm listId={list.id} entry={open.entry} onDone={done} />
                )}
              </Drawer>
            </>
          );
        }}
      </Async>
    </>
  );
};
