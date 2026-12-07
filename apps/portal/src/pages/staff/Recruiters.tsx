import { useState } from 'react';
import type { Company, PendingRecruiter, Recruiter } from '@team-impact/contracts';
import { api } from '../../api';
import { Actions, FormError, useAction } from '../../forms';
import {
  Async,
  Confirm,
  Pill,
  Button,
  formatDate,
  fullName,
  InfoPill,
  PageHeader,
  SectionTitle,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';

/** Approved recruiters grouped under their company, companies A to Z. */
const byCompany = (recruiters: Recruiter[], companies: Company[]) =>
  companies
    .map((c) => ({ company: c, recruiters: recruiters.filter((r) => r.companyId === c.id) }))
    .filter((g) => g.recruiters.length > 0)
    .sort((a, b) => a.company.name.localeCompare(b.company.name));

/**
 * S3 / R13: recruiter sign-ups waiting on staff (approve or decline), and every approved recruiter
 * by company, each with their own suspend and restore. A suspended recruiter is refused everywhere.
 */
export const RecruitersPage = () => {
  const pending = useApi(() => api.staff.recruiterSignUps());
  const approved = useApi(() =>
    Promise.all([api.staff.recruiters(), api.staff.companies()]).then(([r, c]) => byCompany(r, c)),
  );
  const decide = useAction();
  const access = useAction();
  const decline = useAction();
  const suspend = useAction();
  const decisionBusy = decide.busy || decline.busy;
  const accessBusy = access.busy || suspend.busy;
  const [declining, setDeclining] = useState<PendingRecruiter | null>(null);
  const [suspending, setSuspending] = useState<Recruiter | null>(null);

  const reloadAll = () => {
    pending.reload();
    approved.reload();
  };

  return (
    <>
      <PageHeader
        title="Recruiters"
        info={
          <InfoPill label="Approving recruiters">
            Approve recruiters who signed up with a partner company's work email.
          </InfoPill>
        }
      />

      <SectionTitle>Waiting for approval</SectionTitle>
      <FormError>{decide.error}</FormError>
      <Async state={pending.state}>
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(r) => r.id}
            empty="No one is waiting."
            columns={[
              {
                header: 'Name',
                cell: (r) => <span className="ti-weight--semibold">{fullName(r)}</span>,
              },
              { header: 'Work email', cell: (r) => r.email },
              { header: 'Company', cell: (r) => r.company.name },
              { header: 'Requested', cell: (r) => formatDate(r.requestedAt), width: 128 },
              {
                header: 'Decision',
                align: 'right',
                width: 200,
                cell: (r) => (
                  <Actions end>
                    <Button
                      label="Decline…"
                      variant="ghost"
                      size="sm"
                      disabled={decisionBusy}
                      onClick={() => {
                        decide.setError(null);
                        decline.setError(null);
                        setDeclining(r);
                      }}
                    />
                    <Button
                      label="Approve"
                      variant="secondary"
                      icon="check"
                      size="sm"
                      disabled={decisionBusy}
                      onClick={() => decide.run(() => api.staff.approveRecruiter(r.id), reloadAll)}
                    />
                  </Actions>
                ),
              },
            ]}
          />
        )}
      </Async>

      <SectionTitle>Approved recruiters</SectionTitle>
      <FormError>{access.error}</FormError>
      <Async state={approved.state}>
        {(groups) =>
          groups.length === 0 ? (
            <Text color="muted">No approved recruiters yet.</Text>
          ) : (
            <div className="ti-stack">
              {groups.map(({ company, recruiters }) => (
                <section key={company.id} aria-label={company.name} className="ti-stack">
                  <div className="ti-row">
                    <Text as="h3" variant="title">
                      {company.name}
                      {company.status === 'suspended' && ' (company suspended)'}
                    </Text>
                  </div>
                  <Table
                    rows={recruiters}
                    rowKey={(r) => r.user.id}
                    columns={[
                      { header: 'Name', cell: (r) => fullName(r.user), width: '24%' },
                      { header: 'Work email', cell: (r) => r.email },
                      { header: 'Title', cell: (r) => r.title ?? '' },
                      { header: 'Joined', cell: (r) => formatDate(r.joinedAt), width: 128 },
                      {
                        header: 'Status',
                        width: 128,
                        cell: (r) =>
                          r.suspended ? (
                            <Pill tone="attention" label="Suspended" />
                          ) : (
                            <Pill tone="act" label="Active" />
                          ),
                      },
                      {
                        header: 'Access',
                        align: 'right',
                        width: 120,
                        cell: (r) =>
                          r.suspended ? (
                            <Button
                              label="Restore"
                              variant="secondary"
                              size="sm"
                              disabled={accessBusy}
                              onClick={() =>
                                access.run(
                                  () => api.staff.restoreRecruiter(r.user.id),
                                  approved.reload,
                                )
                              }
                            />
                          ) : (
                            <Button
                              label="Suspend…"
                              variant="secondary"
                              size="sm"
                              disabled={accessBusy}
                              onClick={() => {
                                access.setError(null);
                                suspend.setError(null);
                                setSuspending(r);
                              }}
                            />
                          ),
                      },
                    ]}
                  />
                </section>
              ))}
            </div>
          )
        }
      </Async>
      <Confirm
        open={declining !== null}
        title={declining ? `Decline ${fullName(declining)}?` : 'Decline sign-up?'}
        confirmLabel="Decline sign-up"
        busy={decisionBusy}
        error={decline.error}
        effects={[
          { tone: 'lose', text: 'Their request is dropped and they don’t get recruiter access.' },
          { tone: 'note', text: 'No account was made, so there is nothing else to remove.' },
        ]}
        onCancel={() => {
          decline.setError(null);
          setDeclining(null);
        }}
        onConfirm={() =>
          declining &&
          decline.run(
            () => api.staff.declineRecruiter(declining.id),
            () => {
              setDeclining(null);
              reloadAll();
            },
          )
        }
      />
      <Confirm
        open={suspending !== null}
        title={suspending ? `Suspend ${fullName(suspending.user)}?` : 'Suspend recruiter?'}
        confirmLabel="Suspend recruiter"
        busy={accessBusy}
        error={suspend.error}
        effects={[
          { tone: 'lose', text: 'They are locked out of the portal until you restore them.' },
          { tone: 'keep', text: 'Their lists and notes are kept.' },
        ]}
        onCancel={() => {
          suspend.setError(null);
          setSuspending(null);
        }}
        onConfirm={() =>
          suspending &&
          suspend.run(
            () => api.staff.suspendRecruiter(suspending.user.id),
            () => {
              setSuspending(null);
              approved.reload();
            },
          )
        }
      />
    </>
  );
};
