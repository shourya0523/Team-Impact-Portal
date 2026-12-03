import { useState } from 'react';
import { api } from '../../api';
import { Form, FormError, useAction } from '../../forms';
import {
  Async,
  Pill,
  Button,
  formatDate,
  Input,
  InfoPill,
  PageHeader,
  Drawer,
  Table,
} from '../../ui';
import { useApi } from '../../useApi';

/** S3 / R13: partner companies, their email domains and recruiters; onboard and suspend. */
export const CompaniesPage = () => {
  const { state, reload } = useApi(() => api.staff.companies());
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [domains, setDomains] = useState('');
  const create = useAction();
  const status = useAction();

  const add = () =>
    create.run(
      () =>
        api.staff.createCompany({
          name,
          domains: domains
            .split(/[\s,]+/)
            .map((d) => d.trim())
            .filter(Boolean),
        }),
      () => {
        setAdding(false);
        setName('');
        setDomains('');
        reload();
      },
    );

  return (
    <>
      <PageHeader
        title="Companies"
        info={
          <InfoPill label="Recruiter access">
            Anyone who verifies an address on a company's domain gets recruiter access.
          </InfoPill>
        }
        action={<Button label="Add company" icon="plus" onClick={() => setAdding(true)} />}
      />
      <FormError>{status.error}</FormError>
      <Async state={state}>
        {(companies) => (
          <Table
            rows={companies}
            rowKey={(c) => c.id}
            columns={[
              {
                header: 'Company',
                cell: (c) => <span className="ti-weight--semibold">{c.name}</span>,
              },
              { header: 'Email domains', cell: (c) => c.domains.join(', ') },
              { header: 'Recruiters', cell: (c) => c.recruiterCount, align: 'right', width: 104 },
              {
                header: 'Status',
                width: 152,
                cell: (c) =>
                  c.status === 'active' ? (
                    <Pill tone="act" label="Active" />
                  ) : (
                    <Pill tone="attention" label="Suspended" />
                  ),
              },
              { header: 'Onboarded', cell: (c) => formatDate(c.createdAt), width: 128 },
              {
                header: 'Access',
                align: 'right',
                width: 120,
                cell: (c) =>
                  c.status === 'active' ? (
                    <Button
                      label="Suspend"
                      variant="secondary"
                      size="sm"
                      disabled={status.busy}
                      onClick={() => status.run(() => api.staff.suspendCompany(c.id), reload)}
                    />
                  ) : (
                    <Button
                      label="Restore"
                      variant="secondary"
                      size="sm"
                      disabled={status.busy}
                      onClick={() => status.run(() => api.staff.restoreCompany(c.id), reload)}
                    />
                  ),
              },
            ]}
          />
        )}
      </Async>
      <Drawer open={adding} title="Add company" onClose={() => setAdding(false)}>
        <Form onSubmit={add}>
          <Input
            label="Company name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Email domains"
            placeholder="northbeam.com, nb.co"
            required
            value={domains}
            onChange={(e) => setDomains(e.target.value)}
          />
          <InfoPill label="Good to know">
            Personal email domains such as gmail.com are refused. Suspending a company locks its
            recruiters out until you restore it; their lists and notes are kept.
          </InfoPill>
          <FormError>{create.error}</FormError>
          <Button type="submit" label="Add company" disabled={create.busy} />
        </Form>
      </Drawer>
    </>
  );
};
