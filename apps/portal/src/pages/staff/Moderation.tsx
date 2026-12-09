import { useState, type CSSProperties } from 'react';
import type {
  ModerationAction,
  ModerationLogEntry,
  ModerationTicket,
  ResolveTicketRequest,
} from '@team-impact/contracts';
import { api } from '../../api';
import { FormError, Textarea, useAction } from '../../forms';
import {
  Async,
  Button,
  Card,
  Count,
  formatDate,
  fullName,
  Icon,
  InfoPill,
  PageHeader,
  pageCount,
  Pager,
  Pill,
  type PillProps,
  SectionTitle,
  Select,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';
import { HeldPhoto } from './HeldPhoto';

const KIND_LABEL: Record<ModerationLogEntry['target']['kind'], string> = {
  post: 'Post',
  comment: 'Comment',
  event: 'Event',
  profile: 'Profile',
  community: 'Community',
  user: 'Account',
};

const REASON_LABEL: Record<ModerationTicket['reasons'][number], string> = {
  bullying: 'Bullying',
  inappropriate_for_kids: 'Not OK for kids',
  private_information: 'Private info',
  impersonation: 'Impersonation',
  spam: 'Spam',
  other: 'Other',
};

/** An OpenAI moderation category for people: `harassment/threatening` → "Harassment: threatening". */
const flagLabel = (flag: string) => {
  const text = flag.replaceAll('/', ': ').replaceAll('-', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Stopped by the screen before anyone saw it: already removed, but its author can be acted on. */
const isBlocked = (t: ModerationTicket) =>
  t.reportCount === 0 && t.status === 'resolved' && t.resolution === 'remove' && t.flags.length > 0;

/** Why a ticket is here: what reporters said, else what the automated screen flagged. */
const whyOf = (t: ModerationTicket) => {
  if (t.reasons.length) return t.reasons.map((r) => REASON_LABEL[r]).join(', ');
  const flagged = t.flags.map(flagLabel).join(', ');
  if (isBlocked(t)) return `Blocked by the screen: ${flagged}`;
  return flagged ? `Held by the screen: ${flagged}` : 'New, waiting for review';
};

const ACTION: Record<ModerationAction, { label: string; tone: PillProps['tone'] }> = {
  remove: { label: 'Removed', tone: 'attention' },
  keep: { label: 'Kept', tone: 'neutral' },
  warn: { label: 'Warned', tone: 'attention' },
  suspend: { label: 'Suspended', tone: 'attention' },
  unsuspend: { label: 'Unsuspended', tone: 'act' },
};

type AuthorAction = NonNullable<ResolveTicketRequest['authorAction']> | '';
type Tab = 'open' | 'blocked' | 'decided';
/** Where the decision form starts, set by the button that opened it. */
type Start = { resolution: ResolveTicketRequest['resolution']; authorAction: AuthorAction };

/** "Remove, warn or suspend…" on an open report: removing the item, nothing yet for its author. */
const REMOVE: Start = { resolution: 'remove', authorAction: '' };
/** "Warn or suspend…" on what the screen blocked: the item is already removed and stays so. */
const WARN_BLOCKED: Start = { resolution: 'remove', authorAction: 'warn' };

const TABS: { id: Tab; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'decided', label: 'Decided' },
];

const tabOf = (t: ModerationTicket): Tab =>
  t.status === 'open' ? 'open' : isBlocked(t) ? 'blocked' : 'decided';

/** The short reason on a queue row; the item panel spells it out. */
const shortWhy = (t: ModerationTicket): { label: string; tone: PillProps['tone'] } => {
  if (t.status !== 'open' && !isBlocked(t))
    return t.resolution === 'remove'
      ? { label: 'Removed', tone: 'attention' }
      : { label: 'Kept', tone: 'neutral' };
  if (isBlocked(t)) return { label: 'Blocked', tone: 'attention' };
  if (t.reportCount)
    return {
      label: `${t.reportCount} ${t.reportCount === 1 ? 'report' : 'reports'}`,
      tone: 'attention',
    };
  return t.flags.length ? { label: 'Held', tone: 'attention' } : { label: 'New', tone: 'neutral' };
};

/** The decision form inside the item panel: the item, its author and a note for the log. */
const Decision = ({
  ticket,
  start,
  onCancel,
  onDone,
}: {
  ticket: ModerationTicket;
  start: Start;
  onCancel: () => void;
  onDone: () => void;
}) => {
  const { busy, error, run } = useAction();
  const [resolution, setResolution] = useState(start.resolution);
  const [authorAction, setAuthorAction] = useState(start.authorAction);
  const [note, setNote] = useState('');

  const submit = () =>
    run(
      () =>
        api.staff.resolveTicket(ticket.id, {
          resolution,
          ...(authorAction ? { authorAction } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      onDone,
    );

  return (
    <form
      className="ti-triage__form"
      aria-label="Decide this report"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="ti-triage__body ti-hair-top">
        <div className="ti-row ti-row--between">
          <Text as="h3" variant="title">
            Decision
          </Text>
          <InfoPill label="What these do">
            A warning reaches the author as a notification from Team Impact. A suspended account is
            locked out and its content hidden until you unsuspend it. Staff and a team’s last coach
            can’t be suspended; children have no account.
          </InfoPill>
        </div>
        <div className="ti-grid-2">
          {/* What the screen blocked is already removed; only its author is left to decide. */}
          {isBlocked(ticket) ? null : (
            <Select
              label="The item"
              value={resolution}
              onChange={(e) => setResolution(e.target.value as ResolveTicketRequest['resolution'])}
            >
              <option value="remove">Remove it</option>
              <option value="dismiss">Keep it</option>
            </Select>
          )}
          <Select
            label="Its author"
            value={authorAction}
            onChange={(e) => setAuthorAction(e.target.value as AuthorAction)}
          >
            <option value="">No action</option>
            <option value="warn">Send a warning</option>
            <option value="suspend">Suspend their account</option>
          </Select>
        </div>
        <Textarea
          label="Note for the log"
          maxLength={500}
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <FormError>{error}</FormError>
      </div>
      <div className="ti-triage__bar">
        <Button label="Cancel" variant="ghost" onClick={onCancel} />
        <Button type="submit" label="Save decision" disabled={busy} />
      </div>
    </form>
  );
};

/** The selected ticket: what it is, why it is here, what was done, and the decision bar. */
const Item = ({
  ticket,
  history,
  onDone,
}: {
  ticket: ModerationTicket;
  history: ModerationLogEntry[];
  onDone: () => void;
}) => {
  const quick = useAction();
  const [deciding, setDeciding] = useState<Start | null>(null);
  const why = shortWhy(ticket);
  const blocked = isBlocked(ticket);

  return (
    <Card flush lit rise={1} className="ti-triage__item" aria-label="Selected report">
      <div className="ti-triage__head">
        <span className="ti-kind">{KIND_LABEL[ticket.target.kind]}</span>
        <Pill tone={why.tone} label={why.label} />
        <span className="ti-grow" />
        <Text as="span" variant="caption" color="muted">
          Opened {formatDate(ticket.createdAt)}
        </Text>
      </div>
      <div className="ti-triage__body">
        {blocked && (
          <Text weight="semibold" color="attention" className="ti-strip">
            <Icon name="block" />
            Stopped before anyone saw it. Already removed.
          </Text>
        )}
        <blockquote className="ti-quote">{ticket.preview}</blockquote>
        {ticket.imageMediaIds.map((id, index) => (
          <HeldPhoto
            key={id}
            mediaId={id}
            alt={`Photo ${index + 1} of ${ticket.imageMediaIds.length} attached to this post`}
          />
        ))}
        <dl className="ti-facts">
          <dt>Why</dt>
          <dd>{whyOf(ticket)}</dd>
          {ticket.reasons.length > 0 && (
            <>
              <dt>Reported for</dt>
              <dd>
                {ticket.reasons.map((r) => (
                  <Pill key={r} label={REASON_LABEL[r]} />
                ))}
              </dd>
            </>
          )}
          {ticket.reportCount > 0 && (
            <>
              <dt>Reports</dt>
              <dd>
                <Count n={ticket.reportCount} />
              </dd>
            </>
          )}
          {ticket.flags.length > 0 && (
            <>
              <dt>Screen flag</dt>
              <dd>
                {ticket.flags.map((f) => (
                  <Pill key={f} tone="attention" label={flagLabel(f)} />
                ))}
              </dd>
            </>
          )}
        </dl>
        {history.length > 0 && (
          <div className="ti-stack ti-stack--tight">
            <Text as="h3" variant="caption" weight="semibold" color="secondary">
              History
            </Text>
            <ol className="ti-history">
              {history.map((e) => (
                <li key={e.id}>
                  <Icon name="history" size={14} />
                  <span className="ti-color--muted">{formatDate(e.createdAt)}</span>
                  <span>
                    {ACTION[e.action].label} by {fullName(e.actor)}
                    {e.note ? `: ${e.note}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
        <FormError>{quick.error}</FormError>
      </div>
      {deciding ? (
        <Decision
          ticket={ticket}
          start={deciding}
          onCancel={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            onDone();
          }}
        />
      ) : ticket.status === 'open' ? (
        <div className="ti-triage__bar">
          {/* One form decides both the item and its author. */}
          <Button
            label="Remove, warn or suspend…"
            variant="secondary"
            onClick={() => setDeciding(REMOVE)}
          />
          <Button
            label="Keep"
            icon="check-circle"
            disabled={quick.busy}
            onClick={() =>
              quick.run(() => api.staff.resolveTicket(ticket.id, { resolution: 'dismiss' }), onDone)
            }
          />
        </div>
      ) : blocked ? (
        <div className="ti-triage__bar">
          <span className="ti-grow" />
          <Button label="Warn or suspend…" onClick={() => setDeciding(WARN_BLOCKED)} />
        </div>
      ) : null}
    </Card>
  );
};

/** Reports per queue page: the queue stays about as tall as the item beside it. */
const QUEUE_PAGE = 8;

/** Triage: the queue on the left, the selected item with its decision on the right. */
const Triage = ({
  tickets,
  log,
  onChange,
}: {
  tickets: ModerationTicket[];
  log: ModerationLogEntry[];
  onChange: () => void;
}) => {
  const [tab, setTab] = useState<Tab>('open');
  const [picked, setPicked] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const shown = tickets.filter((t) => tabOf(t) === tab);
  // Clamped: deciding the last report on the last page leaves fewer pages.
  const pages = pageCount(shown.length, QUEUE_PAGE);
  const at = Math.min(page, pages);
  const first = (at - 1) * QUEUE_PAGE;
  const onPage = shown.slice(first, first + QUEUE_PAGE);
  const selected = onPage.find((t) => t.id === picked) ?? onPage[0] ?? null;

  return (
    <div className="ti-triage">
      <Card flush lit rise={0} className="ti-triage__queue">
        <div className="ti-triage__head" role="tablist" aria-label="Queue">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className="ti-ltab"
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
            >
              {t.label}
              <span>{tickets.filter((x) => tabOf(x) === t.id).length}</span>
            </button>
          ))}
        </div>
        {shown.length === 0 && (
          <Text color="muted" className="ti-triage__empty">
            {tab === 'open' ? 'No reports. Nice.' : 'Nothing here yet.'}
          </Text>
        )}
        <ul className="ti-queue" aria-label="Reports">
          {onPage.map((t, i) => {
            const why = shortWhy(t);
            return (
              <li key={t.id} className="ti-rise" style={{ '--i': i + 1 } as CSSProperties}>
                <button
                  type="button"
                  className="ti-queue__item"
                  aria-current={selected?.id === t.id}
                  onClick={() => setPicked(t.id)}
                >
                  <span className="ti-row ti-row--nowrap">
                    <span className="ti-kind">{KIND_LABEL[t.target.kind]}</span>
                    <Pill tone={why.tone} label={why.label} />
                    {t.imageMediaIds.length > 0 && (
                      <span className="ti-color--muted">
                        <Icon name="image" size={14} />
                        <span className="ti-visually-hidden">Has a photo</span>
                      </span>
                    )}
                    <span className="ti-grow" />
                    <span className="ti-color--muted">{formatDate(t.createdAt)}</span>
                  </span>
                  <span className="ti-ellipsis" title={t.preview}>
                    {t.preview}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="ti-footbar">
          {shown.length > 0 && (
            <span>
              {first + 1}–{first + onPage.length} of {shown.length}
            </span>
          )}
          {pages > 1 && <Pager page={at} pages={pages} onPage={setPage} label="Reports pages" />}
        </div>
      </Card>
      {selected ? (
        // Keyed so picking another report starts from its own bar, never a half-filled form.
        <Item
          key={selected.id}
          ticket={selected}
          history={log.filter((e) => e.ticketId === selected.id)}
          onDone={onChange}
        />
      ) : (
        <Card rise={1} className="ti-triage__item">
          <Text color="muted">Pick a report to see it here.</Text>
        </Card>
      )}
    </div>
  );
};

/**
 * S4: reported content as tickets: remove or keep the item, warn or suspend its author. Below,
 * suspended accounts (unsuspend) and the log of every staff moderation action.
 */
export const ModerationPage = () => {
  const tickets = useApi(() => api.staff.tickets());
  const suspended = useApi(() => api.staff.suspendedUsers());
  const log = useApi(() => api.staff.moderationLog());
  const unsuspend = useAction();

  const reloadAll = () => {
    tickets.reload();
    suspended.reload();
    log.reload();
  };

  return (
    <>
      <PageHeader
        title="Moderation"
        info={
          <InfoPill label="What lands here" icon="shield">
            Reports from users, and new content the screen held or blocked. Keep approves held
            content.
          </InfoPill>
        }
      />
      <Async state={tickets.state}>
        {(rows) => (
          <Triage
            tickets={rows}
            log={log.state.status === 'ready' ? log.state.data : []}
            onChange={reloadAll}
          />
        )}
      </Async>

      <SectionTitle>Suspended accounts</SectionTitle>
      <FormError>{unsuspend.error}</FormError>
      <Async state={suspended.state}>
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(s) => s.user.id}
            empty="No one is suspended."
            columns={[
              { header: 'Account', cell: (s) => fullName(s.user), width: '22%' },
              { header: 'Reason', cell: (s) => s.reason ?? '' },
              { header: 'By', width: 160, cell: (s) => fullName(s.suspendedBy) },
              { header: 'Since', width: 120, cell: (s) => formatDate(s.suspendedAt) },
              {
                header: 'Access',
                width: 130,
                align: 'right',
                cell: (s) => (
                  <Button
                    label="Unsuspend"
                    variant="secondary"
                    size="sm"
                    disabled={unsuspend.busy}
                    onClick={() =>
                      unsuspend.run(() => api.staff.unsuspendUser(s.user.id), reloadAll)
                    }
                  />
                ),
              },
            ]}
          />
        )}
      </Async>

      <SectionTitle>Action log</SectionTitle>
      <Async state={log.state}>
        {(rows) => (
          <Table
            rows={rows}
            rowKey={(e) => e.id}
            empty="No actions yet."
            columns={[
              { header: 'When', cell: (e) => formatDate(e.createdAt), width: 130 },
              { header: 'Who', width: 160, cell: (e) => fullName(e.actor) },
              {
                header: 'What',
                width: 150,
                cell: (e) => <Pill tone={ACTION[e.action].tone} label={ACTION[e.action].label} />,
              },
              {
                header: 'Target',
                cell: (e) => `${KIND_LABEL[e.target.kind]}: ${e.target.label}`,
                width: '34%',
              },
              { header: 'Note', cell: (e) => e.note ?? '' },
            ]}
          />
        )}
      </Async>
    </>
  );
};
