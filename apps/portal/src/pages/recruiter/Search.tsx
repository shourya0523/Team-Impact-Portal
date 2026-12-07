import { Link, useSearchParams } from 'react-router';
import { api } from '../../api';
import {
  Async,
  Button,
  Card,
  CardThumb,
  fullName,
  Icon,
  InfoPill,
  PageHeader,
  Pill,
  Table,
  Text,
} from '../../ui';
import { useApi } from '../../useApi';
import { AlumPill } from './AlumPill';
import {
  type FilterKey,
  fromSearchParams,
  SearchFilterFields,
  useOfficialCommunities,
} from './SearchFilters';

/**
 * R2–R4: dense results grid with a persistent filter rail. Filters live in the URL, so a search
 * can be shared or reloaded. The official-community filter (R3) shows only while the identity
 * search flag is on, and offers official interest communities only.
 */
export const SearchPage = () => {
  const [params, setParams] = useSearchParams();
  // Only values the contract accepts are sent; a bad grad year shows a hint instead.
  const { values, filters, problems } = fromSearchParams(params);
  const key = params.toString();

  const communities = useOfficialCommunities();
  const results = useApi(() => api.searchAthletes(filters), [key]);
  const set = (k: FilterKey, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(k, value);
    else next.delete(k);
    setParams(next, { replace: true });
  };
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
            <SearchFilterFields
              values={values}
              communities={communities.state}
              problems={problems}
              onChange={set}
              commit="blur"
            />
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
                          <span className="ti-row ti-row--nowrap">
                            <Link
                              to={`/recruiter/athletes/${a.athleteId}`}
                              className="ti-link ti-ellipsis"
                            >
                              {a.firstName} {a.lastName}
                            </Link>
                            {a.alumni && <AlumPill />}
                          </span>
                          <span className="ti-meta ti-ellipsis">{a.position ?? '—'}</span>
                        </span>
                      </span>
                    ),
                  },
                  {
                    header: 'Team',
                    cell: (a) => (a.team ? `${a.team.college.name} · ${a.team.name}` : '—'),
                  },
                  {
                    header: 'Class',
                    width: 128,
                    cell: (a) => (a.classYear ? `Class of ${a.classYear}` : '—'),
                  },
                  { header: 'Major', cell: (a) => a.major ?? '—' },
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
