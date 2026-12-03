import { useState } from 'react';
import type { Community, CommunityKind, StaffCommunity } from '@team-impact/contracts';
import { api } from '../../api';
import { Actions, Form, FormError, useAction } from '../../forms';
import { useSession } from '../../session';
import {
  Async,
  Confirm,
  RowMenu,
  Pill,
  SectionTitle,
  type PillProps,
  Button,
  formatDate,
  fullName,
  InfoPill,
  PageHeader,
  Select,
  Drawer,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';

const KIND: Record<CommunityKind, { label: string; tone: PillProps['tone'] }> = {
  team: { label: 'Team', tone: 'act' },
  team_impact: { label: 'Team Impact', tone: 'act' },
  medical: { label: 'Medical', tone: 'neutral' },
  interest: { label: 'Interest', tone: 'neutral' },
};

/**
 * S4, S10: every community. Only open interest communities can be marked official, which makes them a
 * recruiter filter. Medical ones show a member count but never who's in them. The identity search
 * log sits underneath while the flag is on.
 */
export const CommunitiesPage = () => {
  const { flags } = useSession();
  const communities = useApi(() => api.staff.communities());
  const log = useApi(() => api.staff.identitySearches());

  const toggle = (row: StaffCommunity, official: boolean) =>
    api.staff.setOfficial(row.community.id, official).then(communities.reload);

  // S10: merge duplicates of the same kind, or remove one that breaks the rules.
  const [merging, setMerging] = useState<Community | null>(null);
  const [into, setInto] = useState('');
  const merge = useAction();
  const remove = useAction();
  const [removing, setRemoving] = useState<Community | null>(null);
  const userMade = (c: Community) => c.kind === 'interest' || c.kind === 'medical';
  const isPrivate = (c: Community) => (c.kind === 'interest' || c.kind === 'medical') && c.private;

  return (
    <>
      <PageHeader
        title="Communities"
        info={
          <InfoPill label="Official communities">
            Mark interest communities official to make them recruiter filters.
          </InfoPill>
        }
      />
      <Async state={communities.state}>
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(r) => r.community.id}
            columns={[
              {
                header: 'Community',
                cell: ({ community: c }) => <span className="ti-weight--semibold">{c.name}</span>,
              },
              {
                header: 'Kind',
                width: 180,
                cell: ({ community: c }) => (
                  <span className="ti-row ti-row--nowrap">
                    <Pill tone={KIND[c.kind].tone} label={KIND[c.kind].label} />
                    {(c.kind === 'interest' || c.kind === 'medical') && c.private && (
                      <Pill label="Private" />
                    )}
                  </span>
                ),
              },
              {
                header: 'Members',
                cell: (r) => r.community.memberCount,
                align: 'right',
                width: 88,
              },
              {
                header: 'Findable by recruiters',
                align: 'right',
                width: 160,
                cell: (r) => r.recruiterSearchOptInCount ?? '—',
              },
              {
                header: 'Moderation',
                width: 136,
                cell: ({ community: c }) =>
                  c.moderation === 'approved' ? (
                    <Pill tone="act" label="Approved" />
                  ) : c.moderation === 'in_review' ? (
                    <Pill label="In review" />
                  ) : (
                    <Pill tone="attention" label="Removed" />
                  ),
              },
              {
                header: 'Official',
                align: 'right',
                width: 190,
                cell: (r) =>
                  r.community.kind === 'interest' && r.community.private ? (
                    <Text as="span" variant="caption" color="muted">
                      Private: can’t be official
                    </Text>
                  ) : r.community.kind === 'interest' && r.community.moderation !== 'approved' ? (
                    <Text as="span" variant="caption" color="muted">
                      Approve it first
                    </Text>
                  ) : r.community.kind === 'interest' ? (
                    <Button
                      label={r.community.official ? 'Official' : 'Mark official'}
                      variant="secondary"
                      size="sm"
                      aria-pressed={r.community.official}
                      onClick={() =>
                        r.community.kind === 'interest' && toggle(r, !r.community.official)
                      }
                    />
                  ) : (
                    <Text as="span" variant="caption" color="muted">
                      Can’t be official
                    </Text>
                  ),
              },
              {
                header: 'Actions',
                align: 'right',
                width: 88,
                cell: ({ community: c }) =>
                  userMade(c) && c.moderation !== 'removed' ? (
                    <RowMenu
                      label={`More actions for ${c.name}`}
                      items={[
                        {
                          label: 'Merge…',
                          onSelect: () => {
                            merge.setError(null);
                            setInto('');
                            setMerging(c);
                          },
                        },
                        {
                          label: 'Remove…',
                          disabled: remove.busy,
                          onSelect: () => {
                            remove.setError(null);
                            setRemoving(c);
                          },
                        },
                      ]}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </Async>
      <Confirm
        open={!!removing}
        title={`Remove ${removing?.name ?? 'community'}?`}
        confirmLabel="Remove community"
        busy={remove.busy}
        error={remove.error}
        effects={[{ tone: 'lose', icon: 'trash', text: 'Its posts and events go with it.' }]}
        onCancel={() => setRemoving(null)}
        onConfirm={() =>
          removing &&
          remove.run(
            () => api.staff.removeCommunity(removing.id),
            () => {
              setRemoving(null);
              communities.reload();
            },
          )
        }
      />

      <Drawer open={!!merging} title="Merge a duplicate" onClose={() => setMerging(null)}>
        {merging && communities.state.status === 'ready' && (
          <Form
            onSubmit={() =>
              merge.run(
                () => api.staff.mergeCommunity(merging.id, into),
                () => {
                  setMerging(null);
                  communities.reload();
                },
              )
            }
          >
            <InfoPill label="What a merge does">
              {merging.name}’s members, posts and events move into the community you pick, then{' '}
              {merging.name} is removed. Only the same kind can merge; a private community only
              merges into another private one. Nobody becomes findable by recruiters through a
              merge.
            </InfoPill>
            <Select
              label="Keep this community"
              required
              value={into}
              onChange={(e) => setInto(e.target.value)}
            >
              <option value="">Pick one</option>
              {communities.state.data
                .map((r) => r.community)
                .filter(
                  (c) =>
                    c.id !== merging.id &&
                    c.kind === merging.kind &&
                    c.moderation !== 'removed' &&
                    (!isPrivate(merging) || isPrivate(c)),
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
            <FormError>{merge.error}</FormError>
            <Actions end>
              <Button label="Cancel" variant="ghost" onClick={() => setMerging(null)} />
              <Button type="submit" label="Merge" disabled={merge.busy || !into} />
            </Actions>
          </Form>
        )}
      </Drawer>

      {flags?.identitySearch && (
        <section className="ti-stack">
          <SectionTitle
            count={
              <InfoPill label="What is logged" icon="shield">
                Every recruiter search filtered by an official community.
              </InfoPill>
            }
          >
            Identity search log
          </SectionTitle>
          <Async state={log.state}>
            {(entries) => (
              <Table
                rows={entries}
                rowKey={(e) => e.id}
                empty="No identity searches yet."
                columns={[
                  { header: 'Recruiter', cell: (e) => fullName(e.recruiter) },
                  { header: 'Company', cell: (e) => e.company.name },
                  { header: 'Community', cell: (e) => e.community.name },
                  { header: 'When', width: 120, cell: (e) => `${formatDate(e.searchedAt)}` },
                ]}
              />
            )}
          </Async>
        </section>
      )}
    </>
  );
};
