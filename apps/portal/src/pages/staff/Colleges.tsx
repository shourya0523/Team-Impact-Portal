import { useState } from 'react';
import type { College } from '@team-impact/contracts';
import { api } from '../../api';
import { Actions, Form, FormError, useAction } from '../../forms';
import {
  Async,
  Button,
  Confirm,
  Input,
  InfoPill,
  PageHeader,
  Select,
  Drawer,
  Table,
} from '../../ui';
import { useApi } from '../../useApi';

/** What a merge does to the duplicate's teams, in words. `n` is undefined until teams load. */
const moving = (n: number | undefined, into: string) =>
  n === undefined
    ? `Its teams move to ${into}.`
    : n === 0
      ? 'It has no teams to move.'
      : `Its ${n === 1 ? 'team moves' : `${n} teams move`} to ${into}.`;

type Open =
  | { kind: 'new' }
  | { kind: 'rename' | 'merge'; college: College }
  /** The merge's last step: `into` was picked in the merge drawer. */
  | { kind: 'confirmMerge'; college: College; into: College }
  | null;

/** S6: one name per college, so team creation and the join search never split a college. */
export const CollegesPage = () => {
  const colleges = useApi(() => api.staff.colleges());
  const teams = useApi(() => api.staff.teams());
  const [open, setOpen] = useState<Open>(null);
  const [name, setName] = useState('');
  const [into, setInto] = useState('');
  const { busy, error, run, setError } = useAction();
  const merge = useAction();

  const show = (next: Open) => {
    setError(null);
    setName(next?.kind === 'rename' ? next.college.name : '');
    setInto('');
    setOpen(next);
  };
  const done = () => {
    setOpen(null);
    colleges.reload();
    teams.reload();
  };
  const teamCount = (id: string) =>
    teams.state.status === 'ready' ? teams.state.data.filter((t) => t.college.id === id).length : 0;

  return (
    <>
      <PageHeader
        title="Colleges"
        info={
          <InfoPill label="About this list">
            The managed list staff pick from when creating a team.
          </InfoPill>
        }
        action={<Button label="Add college" icon="plus" onClick={() => show({ kind: 'new' })} />}
      />
      <Async state={colleges.state}>
        {(list) => (
          <>
            <Table
              rows={list}
              rowKey={(c) => c.id}
              columns={[
                {
                  header: 'College',
                  cell: (c) => <span className="ti-weight--semibold">{c.name}</span>,
                },
                { header: 'Teams', width: 96, cell: (c) => teamCount(c.id), align: 'right' },
                {
                  header: 'Actions',
                  width: 220,
                  align: 'right',
                  cell: (c) => (
                    <Actions>
                      <Button
                        label="Rename"
                        variant="ghost"
                        size="sm"
                        onClick={() => show({ kind: 'rename', college: c })}
                      />
                      <Button
                        label="Merge into…"
                        variant="secondary"
                        size="sm"
                        onClick={() => show({ kind: 'merge', college: c })}
                      />
                    </Actions>
                  ),
                },
              ]}
            />
            <Drawer open={open?.kind === 'new'} title="Add college" onClose={() => setOpen(null)}>
              <Form onSubmit={() => run(() => api.staff.createCollege(name), done)}>
                <Input
                  label="Official name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <FormError>{error}</FormError>
                <Button type="submit" label="Add college" disabled={busy} />
              </Form>
            </Drawer>
            <Drawer
              open={open?.kind === 'rename'}
              title="Rename college"
              onClose={() => setOpen(null)}
            >
              {open?.kind === 'rename' && (
                <Form
                  onSubmit={() => run(() => api.staff.renameCollege(open.college.id, name), done)}
                >
                  <Input
                    label="Official name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <FormError>{error}</FormError>
                  <Button type="submit" label="Save" disabled={busy} />
                </Form>
              )}
            </Drawer>
            <Drawer
              open={open?.kind === 'merge'}
              title="Merge a duplicate"
              onClose={() => setOpen(null)}
            >
              {open?.kind === 'merge' && (
                <Form
                  onSubmit={() => {
                    const target = list.find((c) => c.id === into);
                    if (!target) return;
                    merge.setError(null);
                    setOpen({ kind: 'confirmMerge', college: open.college, into: target });
                  }}
                >
                  <InfoPill label="What a merge does">
                    {open.college.name}’s teams move to the college you pick, and{' '}
                    {open.college.name} leaves the list.
                  </InfoPill>
                  <Select
                    label="Keep this college"
                    required
                    value={into}
                    onChange={(e) => setInto(e.target.value)}
                  >
                    <option value="">Pick one</option>
                    {list
                      .filter((c) => c.id !== open.college.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </Select>
                  <Button type="submit" label="Merge…" disabled={busy || merge.busy || !into} />
                </Form>
              )}
            </Drawer>
            {/* A merge can't be undone, so it asks first; Cancel goes back to the pick. */}
            <Confirm
              open={open?.kind === 'confirmMerge'}
              title={
                open?.kind === 'confirmMerge'
                  ? `Merge ${open.college.name} into ${open.into.name}?`
                  : 'Merge colleges?'
              }
              confirmLabel="Merge colleges"
              busy={merge.busy}
              error={merge.error}
              effects={
                open?.kind === 'confirmMerge'
                  ? [
                      {
                        tone: 'lose',
                        text: `${open.college.name} leaves the list for good: a merge can’t be undone.`,
                      },
                      {
                        tone: 'note',
                        text: moving(
                          teams.state.status === 'ready' ? teamCount(open.college.id) : undefined,
                          open.into.name,
                        ),
                      },
                      { tone: 'keep', text: 'Teams keep their members, communities and rosters.' },
                    ]
                  : []
              }
              onCancel={() => {
                merge.setError(null);
                if (open?.kind === 'confirmMerge')
                  setOpen({ kind: 'merge', college: open.college });
              }}
              onConfirm={() =>
                open?.kind === 'confirmMerge' &&
                merge.run(() => api.staff.mergeCollege(open.college.id, open.into.id), done)
              }
            />
          </>
        )}
      </Async>
    </>
  );
};
