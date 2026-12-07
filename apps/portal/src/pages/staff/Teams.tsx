import { useId, useRef, useState } from 'react';
import {
  DIVISIONS,
  SPORTS,
  sportLine,
  TEAM_GENDER_LABELS,
  TEAM_GENDERS,
  UPLOAD_LIMITS,
  type CoachInvite,
  type College,
  type Division,
  type Sport,
  type StaffUpdateTeamRequest,
  type Team,
  type TeamGender,
  type TeamStatus,
  type UserSummary,
} from '@team-impact/contracts';
import { colors, isReadableTeamColor } from '@team-impact/ui-tokens';
import { api } from '../../api';
import { Actions, Form, FormError, useAction } from '../../forms';
import {
  Async,
  Confirm,
  IconButton,
  RowMenu,
  Pill,
  type PillProps,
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
  Tile,
} from '../../ui';
import { useApi } from '../../useApi';

const STATUS: Record<TeamStatus, { label: string; tone: PillProps['tone'] }> = {
  live: { label: 'Live', tone: 'act' },
  invited: { label: 'Waiting on coach', tone: 'attention' },
  archived: { label: 'Archived', tone: 'neutral' },
};

const isSport = (s: string): s is Sport => (SPORTS as readonly string[]).includes(s);

/** Why a typed team colour can't be used, or undefined. Blank means Team Impact navy. */
const colorProblem = (typed: string) =>
  !typed
    ? undefined
    : !/^#[0-9a-fA-F]{6}$/.test(typed)
      ? `Use a 6-digit hex colour like ${colors.brand}`
      : !isReadableTeamColor(typed)
        ? 'Names can’t be read on this colour in white or dark text. Pick a darker or lighter one.'
        : undefined;

type Fields = {
  collegeId: string;
  sport: string;
  gender: TeamGender;
  name: string;
  /** Null for a team with no NCAA division (club teams). */
  division: Division | null;
  /** As typed; blank means navy. */
  color: string;
};

/** One team per college, sport and gender (PRD §3): the team this one would duplicate, if any. */
const duplicateOf = (teams: Team[], f: Fields, except?: string) =>
  teams.find(
    (t) =>
      t.id !== except &&
      t.college.id === f.collegeId &&
      t.sport.toLowerCase() === f.sport.toLowerCase() &&
      t.gender === f.gender,
  );

/** S2 and S7: every field staff set on a team, with the duplicate and colour checks. */
const TeamFields = ({
  form,
  set,
  colleges,
  duplicate,
  onOpenTeam,
}: {
  form: Fields;
  set: (patch: Partial<Fields>) => void;
  colleges: College[];
  duplicate: Team | undefined;
  onOpenTeam: (t: Team) => void;
}) => {
  const typedColor = form.color.trim();
  const colorError = colorProblem(typedColor);
  // A team made before the sport list existed keeps its sport until staff pick a listed one.
  const sports: readonly string[] =
    isSport(form.sport) || !form.sport ? SPORTS : [form.sport, ...SPORTS];
  return (
    <>
      <Select
        label="College"
        required
        value={form.collegeId}
        onChange={(e) => set({ collegeId: e.target.value })}
      >
        <option value="">Pick a college</option>
        {colleges.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
      <Select
        label="Sport"
        required
        value={form.sport}
        onChange={(e) => set({ sport: e.target.value })}
      >
        <option value="">Pick a sport</option>
        {sports.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </Select>
      <Select
        label="Men’s, women’s or coed"
        value={form.gender}
        onChange={(e) => set({ gender: e.target.value as TeamGender })}
      >
        {TEAM_GENDERS.map((g) => (
          <option key={g} value={g}>
            {TEAM_GENDER_LABELS[g]}
          </option>
        ))}
      </Select>
      {duplicate && (
        <div role="alert" className="ti-row ti-row--nowrap">
          <Text as="span" weight="semibold" color="attention" className="ti-grow">
            {duplicate.college.name} already has this team: {duplicate.name}.
          </Text>
          <Button
            label={`Open ${duplicate.name}`}
            variant="ghost"
            size="sm"
            onClick={() => onOpenTeam(duplicate)}
          />
        </div>
      )}
      <Input
        label="Display name"
        placeholder="Women's Soccer"
        required
        value={form.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      <Select
        label="Division"
        value={form.division ?? ''}
        onChange={(e) => set({ division: (e.target.value || null) as Division | null })}
      >
        <option value="">No division</option>
        {DIVISIONS.map((d) => (
          <option key={d} value={d}>
            Division {d}
          </option>
        ))}
      </Select>
      <div className="ti-row ti-row--nowrap ti-row--bottom">
        <div className="ti-grow">
          <Input
            label="Team colour (optional)"
            placeholder={colors.brand}
            value={form.color}
            error={colorError}
            onChange={(e) => set({ color: e.target.value })}
          />
        </div>
        <Tile text="Aa" teamColor={colorError ? null : typedColor || null} size="md" />
      </div>
      <InfoPill label="Good to know">
        The team’s avatar and Impact Card stripe. Leave it blank for Team Impact navy. Add the logo
        once the team exists.
      </InfoPill>
    </>
  );
};

const LOGO_TYPES = UPLOAD_LIMITS.team_logo.mimeTypes as readonly string[];

/** Why a chosen file can't be the logo, or undefined. The API checks the same limits. */
const logoProblem = (file: File) =>
  !LOGO_TYPES.includes(file.type)
    ? 'Use a PNG, JPEG or WebP image.'
    : file.size > UPLOAD_LIMITS.team_logo.maxBytes
      ? `Logos can be up to ${UPLOAD_LIMITS.team_logo.maxBytes / (1024 * 1024)} MB.`
      : undefined;

/**
 * The team's logo: a preview, upload or replace, and remove (which confirms). Saves at once, on its
 * own, rather than with the form's Save; the avatar falls back to the colour and initials.
 */
const TeamLogo = ({ team, onChanged }: { team: Team; onChanged: () => void }) => {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const { busy, error, setError, run } = useAction();
  const remove = useAction();
  const [logoUrl, setLogoUrl] = useState(team.logoUrl);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const initials = `${TEAM_GENDER_LABELS[team.gender][0]}${team.sport[0] ?? ''}`;

  /** The saved team's logo link: a new upload has a new link, so the old image never lingers. */
  const reread = async () => {
    const fresh = (await api.staff.teams()).find((t) => t.id === team.id);
    setLogoUrl(fresh?.logoUrl ?? null);
    onChanged();
  };

  const choose = (file: File | undefined) => {
    if (!file) return;
    const problem = logoProblem(file);
    if (problem) return setError(problem);
    if (typeof URL.createObjectURL === 'function') setPreview(URL.createObjectURL(file));
    void run(
      async () => {
        await api.staff.uploadTeamLogo(team.id, file);
        await reread();
      },
      () => setPreview(null),
    ).finally(() => setPreview(null));
  };

  return (
    <>
      <div className="ti-row ti-row--nowrap ti-row--bottom">
        <Tile text={initials} teamColor={team.color} logoUrl={preview ?? logoUrl} size="md" />
        <div className="ti-grow">
          <Text weight="semibold">Logo</Text>
          <Text color="muted" id={hintId}>
            PNG, JPEG or WebP, up to 2 MB.
          </Text>
        </div>
        <Button
          label={logoUrl ? 'Replace logo' : 'Upload logo'}
          variant="secondary"
          size="sm"
          disabled={busy || remove.busy}
          aria-describedby={hintId}
          onClick={() => input.current?.click()}
        />
        {logoUrl && (
          <Button
            label="Remove logo"
            variant="ghost"
            size="sm"
            disabled={busy || remove.busy}
            onClick={() => {
              remove.setError(null);
              setConfirming(true);
            }}
          />
        )}
        <input
          ref={input}
          type="file"
          hidden
          aria-label="Logo file"
          accept={LOGO_TYPES.join(',')}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <FormError>{error}</FormError>
      <Confirm
        open={confirming}
        title={`Remove the ${team.name} logo?`}
        confirmLabel="Remove logo"
        busy={remove.busy}
        error={remove.error}
        effects={[
          { tone: 'lose', text: 'The logo is deleted for good.' },
          {
            tone: 'keep',
            text: 'The team’s avatar goes back to its colour and initials.',
          },
        ]}
        onCancel={() => {
          remove.setError(null);
          setConfirming(false);
        }}
        onConfirm={() =>
          void remove.run(
            async () => {
              await api.staff.removeTeamLogo(team.id);
              await reread();
            },
            () => setConfirming(false),
          )
        }
      />
    </>
  );
};

/** S2: pick the college from the managed list; one team per college, sport and gender. */
const NewTeam = ({
  teams,
  onDone,
  onStale,
  onOpenTeam,
}: {
  teams: Team[];
  onDone: () => void;
  /** Reloads the team list, so a duplicate the server caught shows its link here too. */
  onStale: () => void;
  onOpenTeam: (t: Team) => void;
}) => {
  const colleges = useApi(() => api.staff.colleges());
  const { busy, error, run } = useAction();
  const [form, setForm] = useState<Fields>({
    collegeId: '',
    sport: '',
    gender: 'women',
    name: '',
    division: 'III',
    color: '',
  });
  const [firstCoachEmail, setFirstCoachEmail] = useState('');
  const set = (patch: Partial<Fields>) => setForm((f) => ({ ...f, ...patch }));
  const duplicate = duplicateOf(teams, form);
  const typedColor = form.color.trim();
  // The sport select is required, so the browser asks for one; only real problems block saving.
  const blocked = !!duplicate || !!colorProblem(typedColor);
  return (
    <Form
      onSubmit={() => {
        const { sport } = form;
        if (blocked || !isSport(sport)) return;
        void run(
          () =>
            api.staff
              .createTeam({
                collegeId: form.collegeId,
                sport,
                gender: form.gender,
                name: form.name,
                division: form.division,
                ...(typedColor ? { color: typedColor.toUpperCase() } : {}),
                firstCoachEmail,
              })
              .catch((e: unknown) => {
                onStale();
                throw e;
              }),
          onDone,
        );
      }}
    >
      <Async state={colleges.state}>
        {(list) => (
          <TeamFields
            form={form}
            set={set}
            colleges={list}
            duplicate={duplicate}
            onOpenTeam={onOpenTeam}
          />
        )}
      </Async>
      <Input
        label="First coach’s email"
        type="email"
        required
        value={firstCoachEmail}
        onChange={(e) => setFirstCoachEmail(e.target.value)}
      />
      <InfoPill label="Good to know">
        Creates the team’s private community and emails the coach a single-use invite, valid for 7
        days.
      </InfoPill>
      <FormError>{error}</FormError>
      <Button type="submit" label="Create team and invite coach" disabled={busy || blocked} />
    </Form>
  );
};

/** S7: staff edit every field set at creation. Only what changed is sent, and logged. */
const EditTeam = ({
  team,
  teams,
  onDone,
  onStale,
  onOpenTeam,
}: {
  team: Team;
  teams: Team[];
  onDone: () => void;
  onStale: () => void;
  onOpenTeam: (t: Team) => void;
}) => {
  const colleges = useApi(() => api.staff.colleges());
  const { busy, error, run } = useAction();
  const [form, setForm] = useState<Fields>({
    collegeId: team.college.id,
    sport: team.sport,
    gender: team.gender,
    name: team.name,
    division: team.division,
    color: team.color ?? '',
  });
  const set = (patch: Partial<Fields>) => setForm((f) => ({ ...f, ...patch }));
  const duplicate = duplicateOf(teams, form, team.id);
  const typedColor = form.color.trim();
  const blocked = !!duplicate || !!colorProblem(typedColor);

  const changes = (): StaffUpdateTeamRequest => {
    // Stored upper case, as the athlete app sends it, so a case change isn't logged as an edit.
    const color = typedColor ? typedColor.toUpperCase() : null;
    return {
      ...(form.collegeId !== team.college.id && { collegeId: form.collegeId }),
      ...(form.sport !== team.sport && isSport(form.sport) && { sport: form.sport }),
      ...(form.gender !== team.gender && { gender: form.gender }),
      ...(form.name !== team.name && { name: form.name }),
      ...(form.division !== team.division && { division: form.division }),
      ...(color !== (team.color?.toUpperCase() ?? null) && { color }),
    };
  };

  return (
    <Form
      onSubmit={() => {
        if (blocked) return;
        const body = changes();
        void run(
          () =>
            Object.keys(body).length
              ? api.staff.updateTeam(team.id, body).catch((e: unknown) => {
                  onStale();
                  throw e;
                })
              : Promise.resolve(),
          onDone,
        );
      }}
    >
      <Async state={colleges.state}>
        {(list) => (
          <TeamFields
            form={form}
            set={set}
            colleges={list}
            duplicate={duplicate}
            onOpenTeam={onOpenTeam}
          />
        )}
      </Async>
      <TeamLogo team={team} onChanged={onStale} />
      <FormError>{error}</FormError>
      <Button type="submit" label="Save" disabled={busy || blocked} />
    </Form>
  );
};

const inviteState = (i: CoachInvite) =>
  i.acceptedAt
    ? 'Accepted'
    : i.revokedAt
      ? 'Revoked'
      : new Date(i.expiresAt) < new Date()
        ? 'Expired'
        : 'Pending';

/** S8: a team's coaches and invites. Invites are single-use and expire after 7 days. */
const Coaches = ({ team }: { team: Team }) => {
  const { state, reload } = useApi(() => api.staff.coaches(team.id), [team.id]);
  const { busy, error, setError, run } = useAction();
  const confirmation = useAction();
  const actionBusy = busy || confirmation.busy;
  const [email, setEmail] = useState('');
  const [asking, setAsking] = useState<
    { kind: 'remove'; coach: UserSummary } | { kind: 'revoke'; invite: CoachInvite } | null
  >(null);
  const archived = team.status === 'archived';
  const ruleId = useId();
  const ask = (next: NonNullable<typeof asking>) => {
    setError(null);
    confirmation.setError(null);
    setAsking(next);
  };
  const cancel = () => {
    confirmation.setError(null);
    setAsking(null);
  };
  const confirmed = () => {
    setAsking(null);
    reload();
  };
  return (
    <>
      <FormError>{error}</FormError>
      <Async state={state}>
        {({ coaches, invites }) => {
          const activeCount = coaches.filter((c) => !c.suspended).length;
          // The newest invite per email is the one a resend replaces; older ones are history.
          const latest = new Set(
            invites
              .filter((i, n) => invites.findIndex((o) => o.email === i.email) === n)
              .map((i) => i.id),
          );
          return (
            <>
              <Text weight="semibold">Coaches</Text>
              {coaches.length ? (
                coaches.map((c) => {
                  const lastActive = team.status === 'live' && !c.suspended && activeCount === 1;
                  return (
                    <div key={c.user.id} className="ti-row ti-row--nowrap">
                      <Text as="span" className="ti-grow">
                        {fullName(c.user)} · since {formatDate(c.joinedAt)}
                      </Text>
                      {c.suspended && <Pill tone="attention" label="Suspended" />}
                      <Button
                        label="Remove…"
                        variant="ghost"
                        size="sm"
                        disabled={actionBusy || lastActive}
                        title={lastActive ? 'Add another coach first' : undefined}
                        aria-describedby={lastActive ? ruleId : undefined}
                        aria-label={`Remove ${fullName(c.user)} as a coach`}
                        onClick={() => ask({ kind: 'remove', coach: c.user })}
                      />
                    </div>
                  );
                })
              ) : (
                <Text color="muted">No coach yet.</Text>
              )}
              <InfoPill label="Last coach rule">
                <span id={ruleId}>
                  A live team always keeps at least one coach. Add another before removing the last
                  one.
                </span>
              </InfoPill>
              <Text weight="semibold">Invites</Text>
              {invites.length === 0 && <Text color="muted">No invites sent.</Text>}
              {invites.map((i) => {
                const s = inviteState(i);
                return (
                  <div key={i.id} className="ti-row ti-row--nowrap">
                    <div className="ti-grow">
                      <Text>
                        {i.email} · {s}
                      </Text>
                      <InfoPill label="Good to know">
                        Sent {formatDate(i.createdAt)} by {fullName(i.invitedBy)}
                        {s === 'Pending' || s === 'Expired'
                          ? ` · ${s === 'Pending' ? 'expires' : 'expired'} ${formatDate(i.expiresAt)}`
                          : ''}
                      </InfoPill>
                    </div>
                    {(s === 'Pending' || s === 'Expired') && latest.has(i.id) && !archived && (
                      <Button
                        label="Resend"
                        variant="ghost"
                        size="sm"
                        disabled={actionBusy}
                        aria-label={`Resend the invite to ${i.email}`}
                        onClick={() => run(() => api.staff.resendInvite(i.id), reload)}
                      />
                    )}
                    {s === 'Pending' && (
                      <Button
                        label="Revoke…"
                        variant="ghost"
                        size="sm"
                        disabled={actionBusy}
                        aria-label={`Revoke the invite to ${i.email}`}
                        onClick={() => ask({ kind: 'revoke', invite: i })}
                      />
                    )}
                  </div>
                );
              })}
            </>
          );
        }}
      </Async>
      {!archived && (
        <Form
          onSubmit={() =>
            run(
              () => api.staff.inviteCoach(team.id, email),
              () => {
                setEmail('');
                reload();
              },
            )
          }
        >
          <Input
            label="Invite a coach by email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" label="Send invite" variant="secondary" disabled={actionBusy} />
        </Form>
      )}
      <Confirm
        open={asking?.kind === 'remove'}
        title={
          asking?.kind === 'remove'
            ? `Remove ${fullName(asking.coach)} as a coach?`
            : 'Remove coach?'
        }
        confirmLabel="Remove coach"
        busy={actionBusy}
        error={confirmation.error}
        effects={[
          {
            tone: 'lose',
            text: `They leave ${team.name}: its community, roster and coach tools.`,
          },
          { tone: 'keep', text: 'Their account and Impact Card stay. You can invite them again.' },
        ]}
        onCancel={cancel}
        onConfirm={() =>
          asking?.kind === 'remove' &&
          confirmation.run(() => api.staff.removeCoach(team.id, asking.coach.id), confirmed)
        }
      />
      <Confirm
        open={asking?.kind === 'revoke'}
        title={
          asking?.kind === 'revoke'
            ? `Revoke the invite to ${asking.invite.email}?`
            : 'Revoke invite?'
        }
        confirmLabel="Revoke invite"
        busy={actionBusy}
        error={confirmation.error}
        effects={[
          { tone: 'lose', text: 'The link in their invite email stops working.' },
          { tone: 'keep', text: 'You can send them a new invite later.' },
        ]}
        onCancel={cancel}
        onConfirm={() =>
          asking?.kind === 'revoke' &&
          confirmation.run(() => api.staff.revokeInvite(asking.invite.id), confirmed)
        }
      />
    </>
  );
};

type Open = { kind: 'new' } | { kind: 'edit' | 'coaches' | 'archive'; team: Team } | null;

/** S2, S7, S8: every team, creating one, editing, archiving and restoring, and its coaches. */
export const TeamsPage = () => {
  const { state, reload } = useApi(() => api.staff.teams());
  const [open, setOpen] = useState<Open>(null);
  const { busy, error, run } = useAction();
  const archive = useAction();
  const teams = state.status === 'ready' ? state.data : [];
  const close = () => setOpen(null);
  const done = () => {
    close();
    reload();
  };
  const openTeam = (team: Team) => setOpen({ kind: 'edit', team });
  const sheetTeam = open && open.kind !== 'new' ? open.team : null;

  return (
    <>
      <PageHeader
        title="Teams"
        info={
          <InfoPill label="About this list">Teams Team Impact has set up, by college.</InfoPill>
        }
        action={<Button label="New team" icon="plus" onClick={() => setOpen({ kind: 'new' })} />}
      />
      <FormError>{error}</FormError>
      <Async state={state}>
        {(list) => (
          <Table
            rows={list}
            rowKey={(t) => t.id}
            columns={[
              {
                header: 'Team',
                cell: (t) => (
                  <span className="ti-cell-main">
                    <Tile
                      text={`${TEAM_GENDER_LABELS[t.gender][0]}${t.sport[0] ?? ''}`}
                      teamColor={t.color}
                      logoUrl={t.logoUrl}
                    />
                    <span className="ti-weight--semibold ti-ellipsis">{t.name}</span>
                  </span>
                ),
              },
              { header: 'College', width: 136, cell: (t) => t.college.name },
              { header: 'Sport', width: 168, cell: (t) => sportLine(t) },
              { header: 'Members', width: 92, cell: (t) => t.memberCount, align: 'right' },
              {
                header: 'Status',
                width: 172,
                cell: (t) => <Pill tone={STATUS[t.status].tone} label={STATUS[t.status].label} />,
              },
              { header: 'Created', width: 120, cell: (t) => formatDate(t.createdAt) },
              {
                header: 'Actions',
                width: 120,
                align: 'right',
                cell: (t) => (
                  <Actions end>
                    <IconButton
                      icon="people"
                      label={`Coaches of ${t.name}`}
                      onClick={() => setOpen({ kind: 'coaches', team: t })}
                    />
                    <IconButton icon="edit" label={`Edit ${t.name}`} onClick={() => openTeam(t)} />
                    <RowMenu
                      label={`More actions for ${t.name}`}
                      items={[
                        t.status === 'archived'
                          ? {
                              label: 'Restore',
                              name: `Restore ${t.name}`,
                              disabled: busy || archive.busy,
                              onSelect: () =>
                                run(() => api.staff.updateTeam(t.id, { archived: false }), reload),
                            }
                          : {
                              label: 'Archive…',
                              name: `Archive ${t.name}`,
                              disabled: busy || archive.busy,
                              onSelect: () => {
                                archive.setError(null);
                                setOpen({ kind: 'archive', team: t });
                              },
                            },
                      ]}
                    />
                  </Actions>
                ),
              },
            ]}
          />
        )}
      </Async>
      <Drawer open={open?.kind === 'new'} title="New team" onClose={close}>
        {open?.kind === 'new' && (
          <NewTeam teams={teams} onDone={done} onStale={reload} onOpenTeam={openTeam} />
        )}
      </Drawer>
      <Drawer
        open={open?.kind === 'edit'}
        title={sheetTeam ? `Edit ${sheetTeam.name}` : 'Edit team'}
        onClose={close}
      >
        {open?.kind === 'edit' && (
          // Keyed so opening a different team (from a duplicate warning) starts a fresh form.
          <EditTeam
            key={open.team.id}
            team={open.team}
            teams={teams}
            onDone={done}
            onStale={reload}
            onOpenTeam={openTeam}
          />
        )}
      </Drawer>
      <Drawer
        open={open?.kind === 'coaches'}
        title={sheetTeam ? `${sheetTeam.name}: coaches` : 'Coaches'}
        onClose={() => {
          close();
          reload();
        }}
      >
        {open?.kind === 'coaches' && <Coaches team={open.team} />}
      </Drawer>
      {/* Archiving closes things restoring doesn't reopen, so it asks first. */}
      <Confirm
        open={open?.kind === 'archive'}
        title={sheetTeam ? `Archive ${sheetTeam.name}?` : 'Archive team?'}
        confirmLabel="Archive team"
        busy={archive.busy}
        error={archive.error}
        effects={[
          {
            tone: 'note',
            icon: 'search',
            text: `${sheetTeam?.name ?? 'The team'} leaves the join search.`,
          },
          { tone: 'lose', text: 'Its pending join requests are declined.' },
          {
            tone: 'lose',
            icon: 'qr',
            text: 'Its QR codes are turned off for good: restoring the team won’t bring them back.',
          },
          { tone: 'keep', text: 'Members keep the team, its community and its roster.' },
        ]}
        onCancel={() => {
          archive.setError(null);
          close();
        }}
        onConfirm={() => sheetTeam && archive.run(() => api.staff.archiveTeam(sheetTeam.id), done)}
      />
    </>
  );
};
