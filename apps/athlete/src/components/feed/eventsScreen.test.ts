import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CalendarEvent } from '@team-impact/contracts';
import Events from '../../app/(app)/events';
import EventDetail from '../../app/(app)/events/[id]';

const mocks = vi.hoisted(() => ({
  events: vi.fn(),
  focus: vi.fn<(reload: () => void) => void>(),
  focused: vi.fn(),
  reload: vi.fn(),
  rsvp: vi.fn(),
  answer: vi.fn<(value: 'going' | 'not_going') => void>(),
  event: undefined as CalendarEvent | undefined,
  otherEvents: [] as CalendarEvent[],
}));

vi.mock('expo-router', () => ({
  router: { push: vi.fn() },
  useFocusEffect: mocks.focus,
  useLocalSearchParams: () => ({ id: mocks.event?.id }),
}));
const childrenOnly = vi.hoisted(
  () =>
    ({ children }: { children?: ReactNode }) =>
      children,
);
vi.mock('react-native', () => ({ Pressable: childrenOnly, View: childrenOnly }));
vi.mock('@/api', () => ({ api: { events: mocks.events, rsvp: mocks.rsvp } }));
vi.mock('@/api/errors', () => ({ describeError: String }));
vi.mock('@/components/activity', () => ({ HeldNote: () => null }));
vi.mock('@/components/feed/eventGroups', () => import('./eventGroups'));
vi.mock('@/components/feed/events', () => import('./events'));
vi.mock('@/components/format', () => import('../format'));
vi.mock('@/components/Report', () => ({ blockable: () => null, ReportButton: () => null }));
vi.mock('@/components/stage', () => ({ Ticket: () => null }));
vi.mock('@/hooks/useApi', () => ({
  useApi: (_load: unknown, deps?: unknown[]) => ({
    state: { status: 'ready', data: deps ? mocks.event : [...mocks.otherEvents, mocks.event] },
    reload: mocks.reload,
  }),
  useFocusedApi: (...args: unknown[]) => {
    mocks.focused(...args);
    return {
      state: { status: 'ready', data: [...mocks.otherEvents, mocks.event] },
      reload: mocks.reload,
    };
  },
}));
vi.mock('@/navigation/role', () => ({ useRole: () => ({ role: 'parent' }) }));
vi.mock('@/ui', () => ({
  Button: () => null,
  Icon: () => null,
  LitBorder: childrenOnly,
  LitEdge: () => null,
  Pill: ({ label }: { label: string }) => createElement('span', null, label),
  RingAvatar: () => null,
  Text: childrenOnly,
  makeStyles: () => () => ({}),
  useTheme: () => ({ tint: {}, text: {} }),
  useStage: () => ({}),
}));
vi.mock('@/components/ui', () => ({
  Async: ({
    state,
    children,
  }: {
    state: { data: unknown };
    children: (data: unknown) => ReactNode;
  }) => children(state.data),
  EmptyState: () => null,
  ErrorText: 'span',
  Gutter: 'div',
  Screen: childrenOnly,
  SectionLabel: childrenOnly,
  Segmented: ({ label, onChange }: { label: string; onChange: typeof mocks.answer }) => {
    if (label === 'Are you going?') mocks.answer.mockImplementation(onChange);
    return null;
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2028-02-28T18:30:00Z') });
  mocks.otherEvents = [];
  mocks.event = {
    id: 'event-1',
    title: 'Team dinner',
    startsAt: '2028-03-01T18:30:00.000Z',
    endsAt: null,
    location: 'Gym',
    host: { firstName: 'Ada', lastName: 'Smith', role: 'coach' },
    community: { kind: 'team', name: 'Soccer' },
    myRsvp: 'going',
    goingCount: 3,
    moderation: 'approved',
  } as CalendarEvent;
});

it('saves a change from Going through the Events hero', async () => {
  mocks.rsvp.mockResolvedValue({ ...mocks.event, myRsvp: 'not_going', goingCount: 2 });
  renderToStaticMarkup(createElement(Events));
  await mocks.answer('not_going');
  expect(mocks.rsvp).toHaveBeenCalledWith('event-1', 'not_going');
});

it('reloads the list after the server rejects a hero RSVP', async () => {
  mocks.rsvp.mockRejectedValue(new Error('This event has already happened.'));
  renderToStaticMarkup(createElement(Events));
  await mocks.answer('not_going');
  expect(mocks.reload).toHaveBeenCalledOnce();
});

it('shows a pending event in the list without hero RSVP controls or a Going badge', () => {
  mocks.event!.moderation = 'in_review';
  const screen = renderToStaticMarkup(createElement(Events));
  expect(screen).toMatch(/Upcoming.*Team dinner/);
  expect(screen).not.toContain('<span>Going</span>');
  expect(screen).not.toContain('No upcoming events.');
  expect(mocks.answer.getMockImplementation()).toBeUndefined();
});

it('loads Events through the focus-aware hook so opening it fetches once', () => {
  renderToStaticMarkup(createElement(Events));
  expect(mocks.focused).toHaveBeenCalledTimes(1);
});

afterEach(() => vi.useRealTimers());

it('shows the first event that has not ended above separate Upcoming and Past lists', async () => {
  mocks.otherEvents = [
    { ...mocks.event!, id: 'old', title: 'Old game', startsAt: '2028-01-02T18:30:00Z' },
    { ...mocks.event!, id: 'recent', title: 'Recent game', startsAt: '2028-02-27T18:30:00Z' },
    {
      ...mocks.event!,
      id: 'live',
      title: 'Current game',
      startsAt: '2028-02-27T18:30:00Z',
      endsAt: '2028-02-28T19:30:00Z',
    },
  ];

  const screen = renderToStaticMarkup(createElement(Events));
  expect(screen).not.toContain('This week');
  expect(screen).toContain('now');
  expect(screen).toMatch(/Upcoming.*Current game.*Team dinner.*Past.*Recent game.*Old game/);
  mocks.rsvp.mockResolvedValue(mocks.event);
  await mocks.answer('not_going');
  expect(mocks.rsvp).toHaveBeenCalledWith('live', 'not_going');
});

it('shows a plain empty line and no hero RSVP when all events have ended', () => {
  mocks.event!.startsAt = '2028-02-28T16:30:00Z';
  const screen = renderToStaticMarkup(createElement(Events));
  expect(screen).toContain('No upcoming events.');
  expect(screen).toMatch(/Past.*Team dinner/);
  expect(mocks.answer.getMockImplementation()).toBeUndefined();
});

it('uses "went" for the count on past event rows', () => {
  mocks.event!.startsAt = '2028-02-28T16:30:00Z';
  expect(renderToStaticMarkup(createElement(Events))).toContain('3 went');
});

it('uses "went" for the count on the past event detail', () => {
  mocks.event!.startsAt = '2028-02-28T16:30:00Z';
  expect(renderToStaticMarkup(createElement(EventDetail))).toContain('3 went');
});
