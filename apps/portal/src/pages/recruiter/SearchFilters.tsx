import {
  ClassYear,
  type Community,
  DIVISIONS,
  REGIONS,
  RecruiterSearchFilters,
} from '@team-impact/contracts';
import { regionName } from '../../athleteCard';
import { api } from '../../api';
import { useSession } from '../../session';
import { Async, Icon, InfoPill, Input, Pill, Select, Text } from '../../ui';
import { type Loadable, useApi } from '../../useApi';

export const FILTER_KEYS = [
  'region',
  'city',
  'sport',
  'major',
  'classYear',
  'division',
  'experience',
  'communityId',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

/** The filters as the controls hold them: text, as in the search URL. Empty means "any". */
export type FilterValues = Partial<Record<FilterKey, string>>;

/** What a grad year that isn't a year shows under the field. */
const YEAR_PROBLEM = 'Grad year should be a year, e.g. 2027.';

/** A field's problem to show under it, e.g. a grad year that isn't a year. */
export type FilterProblems = Partial<Record<FilterKey, string>>;

/**
 * The search URL → what the controls show, the filters to send and problems to show. The URL can
 * be typed or edited, so each value is checked against the contract: a region, division or
 * community that isn't a real choice is dropped, and a grad year that isn't a year stays in its
 * box with a hint instead of being sent.
 */
export const fromSearchParams = (
  params: URLSearchParams,
): { values: FilterValues; filters: RecruiterSearchFilters; problems: FilterProblems } => {
  const values: FilterValues = {};
  const filters: Record<string, string | number> = {};
  const problems: FilterProblems = {};
  for (const k of FILTER_KEYS) {
    const raw = params.get(k)?.trim();
    if (!raw) continue;
    const parsed = RecruiterSearchFilters.shape[k].safeParse(raw);
    if (parsed.success && parsed.data !== undefined) {
      values[k] = raw;
      filters[k] = parsed.data;
    } else if (k === 'classYear') {
      values[k] = raw;
      problems[k] = YEAR_PROBLEM;
    }
  }
  return { values, filters: filters as RecruiterSearchFilters, problems };
};

/** Saved filters (a list's) → the controls' text values. */
export const toFilterValues = (filters: RecruiterSearchFilters): FilterValues =>
  Object.fromEntries(
    FILTER_KEYS.flatMap((k) => (filters[k] === undefined ? [] : [[k, String(filters[k])]])),
  );

/**
 * The controls' text → filters to save, or a problem to show. Blank values are dropped; the grad
 * year has to be a year.
 */
export const toSearchFilters = (
  values: FilterValues,
): { filters: RecruiterSearchFilters } | { problem: string } => {
  const filters: Record<string, string | number> = {};
  for (const k of FILTER_KEYS) {
    const v = values[k]?.trim();
    if (!v) continue;
    if (k === 'classYear') {
      const year = Number(v);
      if (!ClassYear.safeParse(year).success) return { problem: YEAR_PROBLEM };
      filters[k] = year;
    } else filters[k] = v;
  }
  return { filters: filters as RecruiterSearchFilters };
};

/** Official interest communities (either category) while identity search is on; none otherwise. */
export const useOfficialCommunities = (enabled = true) => {
  const { flags } = useSession();
  const show = enabled && flags?.identitySearch;
  return useApi(
    () =>
      show
        ? api.communities().then((all) => all.filter((c) => c.kind === 'interest' && c.official))
        : Promise.resolve([] as Community[]),
    [show],
  );
};

const LABEL: Record<FilterKey, string> = {
  region: 'Region',
  city: 'City',
  sport: 'Sport',
  major: 'Major',
  classYear: 'Grad year',
  division: 'Division',
  experience: 'Experience',
  communityId: 'Official community',
};

/**
 * Saved filters as short "Label: value" lines, in the order the controls show them. A community
 * the viewer can't see any more (no longer official, or the flag is off) still shows as set.
 */
export const describeFilters = (filters: RecruiterSearchFilters, communities: Community[] = []) =>
  FILTER_KEYS.flatMap((k) => {
    const v = filters[k];
    if (v === undefined) return [];
    const value =
      k === 'region'
        ? regionName(filters.region ?? null)
        : k === 'division'
          ? `Division ${v}`
          : k === 'communityId'
            ? (communities.find((c) => c.id === v)?.name ?? 'An official community')
            : String(v);
    return [{ key: k, label: LABEL[k], value }];
  });

/**
 * The recruiter search filters, shared by Search (R2–R4) and a list's filters (open community §6).
 * `commit="blur"` updates text values when the recruiter finishes typing (Search runs a query per
 * change); `commit="change"` keeps every control live, for a form that saves on submit. The
 * official-community filter (R3) shows only while the identity search flag is on.
 */
export const SearchFilterFields = ({
  values,
  communities,
  onChange,
  commit = 'change',
  problems = {},
}: {
  values: FilterValues;
  communities: Loadable<Community[]>;
  onChange: (key: FilterKey, value: string) => void;
  commit?: 'blur' | 'change';
  /** Hints to show under fields, e.g. a grad year that isn't a year. */
  problems?: FilterProblems;
}) => {
  const { flags } = useSession();

  const text = (k: FilterKey, placeholder: string) =>
    commit === 'blur' ? (
      <Input
        label={LABEL[k]}
        defaultValue={values[k] ?? ''}
        placeholder={placeholder}
        error={problems[k]}
        // The grad year is a year: a number pad on touch screens.
        inputMode={k === 'classYear' ? 'numeric' : undefined}
        onBlur={(e) => onChange(k, e.target.value.trim())}
        onKeyDown={(e) => e.key === 'Enter' && onChange(k, e.currentTarget.value.trim())}
      />
    ) : (
      <Input
        label={LABEL[k]}
        value={values[k] ?? ''}
        placeholder={placeholder}
        error={problems[k]}
        inputMode={k === 'classYear' ? 'numeric' : undefined}
        onChange={(e) => onChange(k, e.target.value)}
      />
    );

  return (
    <>
      <Select
        label={LABEL.region}
        value={values.region ?? ''}
        onChange={(e) => onChange('region', e.target.value)}
      >
        <option value="">Any</option>
        {REGIONS.map((r) => (
          <option key={r} value={r}>
            {regionName(r)}
          </option>
        ))}
      </Select>
      {text('city', 'e.g. Boston')}
      {text('sport', 'e.g. Soccer')}
      {text('major', 'e.g. Economics')}
      {text('classYear', 'e.g. 2027')}
      <Select
        label={LABEL.division}
        value={values.division ?? ''}
        onChange={(e) => onChange('division', e.target.value)}
      >
        <option value="">Any</option>
        {DIVISIONS.map((d) => (
          <option key={d} value={d}>
            Division {d}
          </option>
        ))}
      </Select>
      {text('experience', 'e.g. internship')}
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
          <Async state={communities}>
            {(communities) => (
              <Select
                label={LABEL.communityId}
                value={values.communityId ?? ''}
                onChange={(e) => onChange('communityId', e.target.value)}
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
    </>
  );
};
