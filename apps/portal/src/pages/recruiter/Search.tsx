import { Link, useSearchParams } from 'react-router';
import { type AthleteSearchQuery, DIVISIONS, REGIONS } from '@team-impact/contracts';
import { regionName } from '../../athleteCard';
import { api } from '../../api';
import { useSession } from '../../session';
import {
  Async,
  Button,
  Card,
  CardThumb,
  fullName,
  Icon,
  InfoPill,
  Input,
  PageHeader,
  Pill,
  Select,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';

const FILTER_KEYS = [
  'region',
  'city',
  'sport',
  'major',
  'classYear',
  'division',
  'experience',
  'communityId',
] as const;
type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

/**
 * R2–R4: dense results grid with a persistent filter rail. Filters live in the URL, so a search
 * can be shared or reloaded. The official-community filter (R3) shows only while the identity
 * search flag is on, and offers official interest communities only.
 */
export const SearchPage = () => {
  const { flags } = useSession();
  const [params, setParams] = useSearchParams();
  const filters: Filters = Object.fromEntries(
    FILTER_KEYS.map((k) => [k, params.get(k) ?? undefined]).filter(([, v]) => v),
  );
  const key = params.toString();

  const results = useApi(
    () => api.searchAthletes(filters as Omit<AthleteSearchQuery, 'cursor' | 'limit'>),
    [key],
  );
  const officialCommunities = useApi(
    () =>
      flags?.identitySearch
        ? api.communities().then((all) => all.filter((c) => c.kind === 'interest' && c.official))
        : Promise.resolve([]),
    [flags?.identitySearch],
  );

  const set = (k: keyof Filters, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(k, value);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const text = (k: keyof Filters, label: string, placeholder: string) => (
    <Input
      label={label}
      defaultValue={filters[k] ?? ''}
      placeholder={placeholder}
      // Search as the recruiter finishes typing a value, not on every key.
      onBlur={(e) => set(k, e.target.value.trim())}
      onKeyDown={(e) => e.key === 'Enter' && set(k, e.currentTarget.value.trim())}
    />
  );

  const active = Object.keys(filters).length;

  return (
    <>
      <PageHeader
        title="Search athletes"
        info={
          <InfoPill label="Who appears" icon="eye">
            Athletes with a published Impact Card who are open to recruiting.
          </InfoPill>
        }
      />
      <div className="ti-row ti-row--nowrap ti-row--top ti-row--wide">
        <Card className="ti-rail" rise={0}>
          <form
            // Remount on every change so the text boxes show the URL's values, e.g. after Clear.
            key={key}
            aria-label="Filters"
            onSubmit={(e) => e.preventDefault()}
            className="ti-stack"
          >
            <div className="ti-row ti-row--nowrap">
              <span className="ti-color--act">
                <Icon name="filter" />
              </span>
              <Text as="h2" weight="semibold" className="ti-grow">
                Filters{' '}
                {active > 0 && (
                  <span className="ti-color--act" aria-label={`${active} active`}>
                    {active}
                  </span>
                )}
              </Text>
              {key && (
                <Button
                  label="Clear filters"
                  variant="ghost"
                  size="sm"
                  onClick={() => setParams({}, { replace: true })}
                />
              )}
            </div>
            <Select
              label="Region"
              value={filters.region ?? ''}
              onChange={(e) => set('region', e.target.value)}
            >
              <option value="">Any</option>
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {regionName(r)}
                </option>
              ))}
            </Select>
            {text('city', 'City', 'e.g. Boston')}
            {text('sport', 'Sport', 'e.g. Soccer')}
            {text('major', 'Major', 'e.g. Economics')}
            {text('classYear', 'Grad year', 'e.g. 2027')}
            <Select
              label="Division"
              value={filters.division ?? ''}
              onChange={(e) => set('division', e.target.value)}
            >
              <option value="">Any</option>
              {DIVISIONS.map((d) => (
                <option key={d} value={d}>
                  Division {d}
                </option>
              ))}
            </Select>
            {text('experience', 'Experience', 'e.g. internship')}
            {flags?.identitySearch && (
              <div className="ti-stack ti-hair-top ti-section">
                <div className="ti-row ti-row--nowrap">
                  <span className="ti-color--act">
                    <Icon name="shield" />
                  </span>
                  <Text as="h2" weight="semibold">
                    Identity search
                  </Text>
                </div>
                <div className="ti-row">
                  <Pill label="Opt-in" />
                  <Pill label="Logged" />
                </div>
                <Async state={officialCommunities.state}>
                  {(communities) => (
                    <Select
                      label="Official community"
                      value={filters.communityId ?? ''}
                      onChange={(e) => set('communityId', e.target.value)}
                    >
                      <option value="">Any</option>
                      {communities.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Async>
                <InfoPill label="How it works" icon="shield">
                  Only official interest communities are filters, and only members who chose to be
                  searchable through one appear. Every search by community is logged.
                </InfoPill>
              </div>
            )}
          </form>
        </Card>

        <div className="ti-grow">
          <Async state={results.state}>
            {(page) => (
              <Table
                label="Athletes"
                rows={page.items}
                rowKey={(a) => a.id}
                empty="No athletes match these filters."
                toolbar={
                  <Text role="status" weight="semibold">
                    {page.items.length} {page.items.length === 1 ? 'athlete' : 'athletes'}
                  </Text>
                }
                columns={[
                  {
                    header: 'Athlete',
                    width: '26%',
                    cell: (a) => (
                      <span className="ti-cell-main">
                        <CardThumb
                          photoUrl={a.photoUrl}
                          number={a.jerseyNumber}
                          name={fullName(a)}
                          teamColor={a.team?.color}
                        />
                        <span className="ti-cell-stack">
                          <Link
                            to={`/recruiter/athletes/${a.athleteId}`}
                            className="ti-link ti-ellipsis"
                          >
                            {a.firstName} {a.lastName}
                          </Link>
                          <span className="ti-meta ti-ellipsis">{a.position ?? '—'}</span>
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: 'Team',
                    cell: (a) => (a.team ? `${a.team.college.name} · ${a.team.name}` : 'Alumni'),
                  },
                  { header: 'Class', width: 128, cell: (a) => `Class of ${a.classYear}` },
                  { header: 'Major', cell: (a) => a.major },
                  { header: 'Location', width: 112, cell: (a) => a.city ?? '—' },
                  {
                    header: 'Recruiting',
                    width: 112,
                    cell: () => <Pill label="Open" tone="act" />,
                  },
                ]}
              />
            )}
          </Async>
        </div>
      </div>
    </>
  );
};
