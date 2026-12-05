import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type {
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
  Table,
} from '../../ui';
import { useApi } from '../../useApi';

type Available = Extract<RecruiterListEntry, { available: true }>;

type Open = { kind: 'rename' } | { kind: 'delete' } | { kind: 'note'; entry: Available } | null;

/** The owner renames and deletes a list; once they've left, anyone at the company can. */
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
 * R6: one list's athletes, who added them, and the company's latest note on each. Athletes who've
 * left the employer portal show as "no longer available", with nothing about who they were.
 */
export const ListPage = () => {
  const { id = '' } = useParams();
  const { me } = useSession();
  const navigate = useNavigate();
  const { state, reload } = useApi(() => api.list(id), [id]);
  const [open, setOpen] = useState<Open>(null);
  const action = useAction();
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
              <FormError>{action.error}</FormError>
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
                        </span>
                      ) : (
                        <span className="ti-color--secondary">No longer available</span>
                      ),
                  },
                  {
                    header: 'Team',
                    width: 140,
                    cell: (e) => (e.available ? (e.card.team?.name ?? 'Alumni') : '—'),
                  },
                  {
                    header: 'Major',
                    width: 120,
                    cell: (e) => (e.available ? e.card.major : '—'),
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
                          label="Remove"
                          variant="secondary"
                          size="sm"
                          disabled={action.busy}
                          onClick={() =>
                            action.run(() => api.removeFromList(list.id, e.id), reload)
                          }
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
              <DeleteList
                list={open?.kind === 'delete' ? list : null}
                busy={action.busy}
                error={action.error}
                onCancel={() => setOpen(null)}
                onConfirm={() =>
                  action.run(
                    () => api.deleteList(list.id),
                    () => navigate('/recruiter/lists'),
                  )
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
