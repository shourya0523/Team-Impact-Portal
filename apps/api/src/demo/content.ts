// =============================================================================================
// More sample data for the staging demo (docs/deploy-demo.md), on top of the fixture world.
//
// The fixtures are sized for tests: 8 cards, 8 posts, no likes, RSVPs or notifications. A demo
// needs every screen to have something on it, so this adds:
//   - 12 athletes and alumni on three teams (two new team communities), with published cards,
//     so recruiter search, lists and the swipe deck have depth;
//   - card photos for everyone with a card: CC0 illustrated portraits;
//   - photo posts, comments, events, likes, RSVPs and each persona's notifications, dated
//     relative to when the data is loaded so the feed always looks current;
//   - Northbeam's saved searches, list entries and passes.
//
// Images are served by the portal's static site (apps/portal/public/demo-media, CREDITS.md
// there): CC0 and public-domain photos, and DiceBear "Notionists" portraits (CC0). Addresses
// follow the same rules as ./staging-rows.ts: @demo.invalid only, no LinkedIn links.
// Every child and teen rule still holds: none of this adds a child or teen, puts anyone in the
// medical (care resources) community, or makes a teen's contact details visible.
// =============================================================================================
import { demoEmail } from '@team-impact/contracts';
import type { PgTable } from 'drizzle-orm/pg-core';
import * as schema from '../db/schema';
import type { SeedRows } from '../db/seed/load';
import { id, USERS } from '../mock/fixtures';

type Row = Record<string, unknown>;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const SEASON = '2026-27';
const TERMS_VERSION = '2026-12-draft.2';

// Fixture ids this builds on (src/mock/fixtures.ts).
const TUFTS = id(701);
const NORTHEASTERN = id(702);
const NORTHBEAM = id(801);
const W_SOCCER = id(201);
const W_BASKETBALL = id(210);
const C_SOCCER = id(301);
const C_TEAM_IMPACT = id(302);
const C_FIRST_GEN = id(304); // official: the identity-search filter
const C_FINANCE = id(305);
const C_CAPTAINS = id(307);
const FALL_INTERNS = id(901);

// New ids, clear of the fixtures'.
const M_HOCKEY = id(211);
const C_BASKETBALL = id(308);
const C_HOCKEY = id(309);
const COACH_HOCKEY = id(132);

/** Portraits in apps/portal/public/demo-media/people, by `first-last`. */
const slug = (first: string, last: string) => `${first}-${last}`.toLowerCase();
const PORTRAITS = new Set([
  'jordan-lee',
  'sam-ortiz',
  'riley-park',
  'ava-brooks',
  'priya-shah',
  'chris-doyle',
  'lisa-gomez',
  'zoe-martin',
  'hannah-cho',
  'imani-okafor',
  'grace-liu',
  'maddie-byrne',
  'marcus-bell',
  'diego-alvarez',
  'ethan-walsh',
  'owen-murphy',
  'jasmine-ford',
  'ben-carter',
  'nina-patel',
]);

interface Athlete {
  n: number;
  first: string;
  last: string;
  team: string;
  community: string;
  college: string;
  sport: string;
  position: string;
  jersey: string;
  gradYear: number;
  major: string;
  division: 'I' | 'III';
  city: string;
  hometown: string;
  open: boolean;
  alum?: boolean;
  firstGen?: boolean;
  finance?: boolean;
  captain?: boolean;
  experience: { role: string; organization: string; period: string }[];
  skills: string[];
  lookingFor: string | null;
  story?: string;
}

const ATHLETES: Athlete[] = [
  {
    n: 120,
    first: 'Zoe',
    last: 'Martin',
    team: W_SOCCER,
    community: C_SOCCER,
    college: TUFTS,
    sport: 'Soccer',
    position: 'Goalkeeper',
    jersey: '01',
    gradYear: 2027,
    major: 'Mechanical Engineering',
    division: 'III',
    city: 'Medford',
    hometown: 'Portland, ME',
    open: true,
    captain: true,
    experience: [
      { role: 'Design team lead', organization: 'Tufts Formula SAE', period: '2025 – Now' },
      { role: 'Manufacturing intern', organization: 'Harbor Robotics', period: 'Summer 2026' },
    ],
    skills: ['SolidWorks', 'CAD', 'Team leadership'],
    lookingFor: 'Mechanical engineering co-op or internship',
  },
  {
    n: 121,
    first: 'Hannah',
    last: 'Cho',
    team: W_SOCCER,
    community: C_SOCCER,
    college: TUFTS,
    sport: 'Soccer',
    position: 'Defender',
    jersey: '04',
    gradYear: 2028,
    major: 'Data Science',
    division: 'III',
    city: 'Medford',
    hometown: 'Edison, NJ',
    open: true,
    firstGen: true,
    experience: [
      { role: 'Research assistant', organization: 'Tufts Sports Analytics Lab', period: '2026' },
    ],
    skills: ['Python', 'SQL', 'Tableau'],
    lookingFor: 'Data analyst internship, summer 2027',
  },
  {
    n: 122,
    first: 'Imani',
    last: 'Okafor',
    team: W_BASKETBALL,
    community: C_BASKETBALL,
    college: TUFTS,
    sport: 'Basketball',
    position: 'Guard',
    jersey: '03',
    gradYear: 2027,
    major: 'Political Science',
    division: 'III',
    city: 'Medford',
    hometown: 'Atlanta, GA',
    open: true,
    firstGen: true,
    captain: true,
    experience: [
      {
        role: 'Legislative intern',
        organization: 'Massachusetts State House',
        period: 'Spring 2026',
      },
      { role: 'Campus tour guide', organization: 'Tufts Admissions', period: '2024 – Now' },
    ],
    skills: ['Public speaking', 'Policy research', 'French'],
    lookingFor: 'Public policy or consulting internship',
    story:
      'Our team was matched with a Team Impact kid two seasons ago. She runs our pre-game huddle now.',
  },
  {
    n: 123,
    first: 'Grace',
    last: 'Liu',
    team: W_BASKETBALL,
    community: C_BASKETBALL,
    college: TUFTS,
    sport: 'Basketball',
    position: 'Forward',
    jersey: '22',
    gradYear: 2026,
    major: 'Economics',
    division: 'III',
    city: 'Medford',
    hometown: 'San Jose, CA',
    open: true,
    finance: true,
    experience: [
      { role: 'Summer analyst', organization: 'Charles River Advisors', period: 'Summer 2025' },
      { role: 'President', organization: 'Tufts Women in Finance', period: '2025 – Now' },
    ],
    skills: ['Excel', 'Valuation', 'Mandarin'],
    lookingFor: 'Full-time analyst role, 2026',
  },
  {
    n: 124,
    first: 'Maddie',
    last: 'Byrne',
    team: W_BASKETBALL,
    community: C_BASKETBALL,
    college: TUFTS,
    sport: 'Basketball',
    position: 'Center',
    jersey: '34',
    gradYear: 2028,
    major: 'Psychology',
    division: 'III',
    city: 'Medford',
    hometown: 'Worcester, MA',
    open: true,
    experience: [
      { role: 'Camp counselor', organization: 'Hoops for Kids', period: 'Summers 2023 – 26' },
    ],
    skills: ['Coaching', 'Research methods'],
    lookingFor: 'Research or HR internship',
  },
  {
    n: 125,
    first: 'Marcus',
    last: 'Bell',
    team: M_HOCKEY,
    community: C_HOCKEY,
    college: NORTHEASTERN,
    sport: 'Hockey',
    position: 'Defenseman',
    jersey: '05',
    gradYear: 2027,
    major: 'Business Administration',
    division: 'I',
    city: 'Boston',
    hometown: 'Minneapolis, MN',
    open: true,
    captain: true,
    experience: [
      { role: 'Co-op, operations', organization: 'Bay State Logistics', period: 'Jan – Jun 2026' },
    ],
    skills: ['Operations', 'Excel', 'Negotiation'],
    lookingFor: 'Operations or supply chain role',
  },
  {
    n: 126,
    first: 'Diego',
    last: 'Alvarez',
    team: M_HOCKEY,
    community: C_HOCKEY,
    college: NORTHEASTERN,
    sport: 'Hockey',
    position: 'Forward',
    jersey: '17',
    gradYear: 2026,
    major: 'Computer Engineering',
    division: 'I',
    city: 'Boston',
    hometown: 'Miami, FL',
    open: true,
    firstGen: true,
    experience: [
      { role: 'Co-op, firmware', organization: 'Lumen Devices', period: 'Jul – Dec 2025' },
      { role: 'Peer mentor', organization: 'NU First-Gen Network', period: '2024 – Now' },
    ],
    skills: ['C++', 'Embedded systems', 'Spanish'],
    lookingFor: 'Full-time hardware engineering role',
  },
  {
    n: 127,
    first: 'Ethan',
    last: 'Walsh',
    team: M_HOCKEY,
    community: C_HOCKEY,
    college: NORTHEASTERN,
    sport: 'Hockey',
    position: 'Goalie',
    jersey: '30',
    gradYear: 2028,
    major: 'Finance',
    division: 'I',
    city: 'Boston',
    hometown: 'Providence, RI',
    open: true,
    finance: true,
    experience: [
      { role: 'Investment club analyst', organization: 'NU Husky Fund', period: '2025 – Now' },
    ],
    skills: ['Financial modeling', 'Bloomberg'],
    lookingFor: 'Finance internship, summer 2027',
  },
  {
    n: 128,
    first: 'Owen',
    last: 'Murphy',
    team: M_HOCKEY,
    community: C_HOCKEY,
    college: NORTHEASTERN,
    sport: 'Hockey',
    position: 'Center',
    jersey: '12',
    gradYear: 2027,
    major: 'Marketing',
    division: 'I',
    city: 'Boston',
    hometown: 'Buffalo, NY',
    // Not open to recruiting: never on the employer portal (shows the rule in the demo).
    open: false,
    experience: [{ role: 'Social media lead', organization: 'NU Hockey', period: '2025 – Now' }],
    skills: ['Content strategy', 'Video editing'],
    lookingFor: null,
  },
  {
    n: 129,
    first: 'Jasmine',
    last: 'Ford',
    team: W_SOCCER,
    community: C_SOCCER,
    college: TUFTS,
    sport: 'Soccer',
    position: 'Midfielder',
    jersey: '10',
    gradYear: 2023,
    major: 'Economics',
    division: 'III',
    city: 'Boston',
    hometown: 'Hartford, CT',
    open: true,
    alum: true,
    finance: true,
    experience: [
      { role: 'Associate', organization: 'Kendall Square Partners', period: '2025 – Now' },
      { role: 'Analyst', organization: 'Back Bay Capital', period: '2023 – 25' },
    ],
    skills: ['Private equity', 'Due diligence', 'Mentoring'],
    lookingFor: 'Mentoring current athletes',
    story: 'Happy to review resumes for anyone heading into finance recruiting.',
  },
  {
    n: 130,
    first: 'Ben',
    last: 'Carter',
    team: M_HOCKEY,
    community: C_HOCKEY,
    college: NORTHEASTERN,
    sport: 'Hockey',
    position: 'Forward',
    jersey: '19',
    gradYear: 2024,
    major: 'Mechanical Engineering',
    division: 'I',
    city: 'Cambridge',
    hometown: 'Burlington, VT',
    open: true,
    alum: true,
    experience: [
      { role: 'Product engineer', organization: 'Atlas Mobility', period: '2024 – Now' },
    ],
    skills: ['Product design', 'Prototyping'],
    lookingFor: 'Senior product engineering roles',
  },
  {
    n: 131,
    first: 'Nina',
    last: 'Patel',
    team: W_BASKETBALL,
    community: C_BASKETBALL,
    college: TUFTS,
    sport: 'Basketball',
    position: 'Guard',
    jersey: '11',
    gradYear: 2027,
    major: 'Biology',
    division: 'III',
    city: 'Medford',
    hometown: 'Houston, TX',
    open: true,
    firstGen: true,
    experience: [
      {
        role: 'Research intern',
        organization: 'Boston Children’s research lab',
        period: 'Summer 2026',
      },
    ],
    skills: ['Lab techniques', 'R', 'Science writing'],
    lookingFor: 'Biotech research internship',
  },
];

const athlete = (n: number) => ATHLETES.find((a) => a.n === n)!;
const uid = (a: Athlete) => id(a.n);

export interface DemoContentOptions {
  /** When the data is loaded: posts and events are dated around it. */
  now: number;
  /** Where demo-media is served (the portal's URL); without it, no photos are set. */
  mediaBase?: string;
}

/** The staging rows with the demo's extra content added (above). */
export const withDemoContent = (
  rows: SeedRows,
  { now, mediaBase }: DemoContentOptions,
): SeedRows => {
  const tables = new Map<PgTable, Row[]>(rows.map(([t, r]) => [t, [...(r as Row[])]]));
  const order: PgTable[] = rows.map(([t]) => t);
  const of = (t: PgTable) => {
    if (!tables.has(t)) {
      tables.set(t, []);
      order.push(t);
    }
    return tables.get(t)!;
  };
  const ago = (days: number, hours = 0) => new Date(now - days * DAY - hours * HOUR);
  const startOfDay = Math.floor(now / DAY) * DAY;
  /** `days` from today at `hourUtc` (17:00 UTC is noon in Boston). */
  const ahead = (days: number, hourUtc: number) =>
    new Date(startOfDay + days * DAY + hourUtc * HOUR);
  const photo = (file: string) => (mediaBase ? `${mediaBase}/demo-media/${file}` : null);
  const portrait = (first: string, last: string) =>
    PORTRAITS.has(slug(first, last)) ? photo(`people/${slug(first, last)}.png`) : null;

  // --- Teams and their communities -----------------------------------------------------------
  of(schema.teams).push({
    id: M_HOCKEY,
    collegeId: NORTHEASTERN,
    sport: 'Hockey',
    gender: 'men',
    division: 'I',
    displayName: "Men's Hockey",
    about: 'Huskies hockey, Team Impact partner since 2025.',
    color: '#C8102E',
    status: 'live',
    createdAt: ago(60),
  });
  of(schema.communities).push(
    {
      id: C_BASKETBALL,
      kind: 'team',
      name: "Tufts Women's Basketball",
      about: 'The team, its families and coaches.',
      teamId: W_BASKETBALL,
      category: 'general',
      official: false,
      status: 'approved',
      createdBy: null,
      createdAt: ago(60),
    },
    {
      id: C_HOCKEY,
      kind: 'team',
      name: "Northeastern Men's Hockey",
      about: 'The team, its families and coaches.',
      teamId: M_HOCKEY,
      category: 'general',
      official: false,
      status: 'approved',
      createdBy: null,
      createdAt: ago(60),
    },
  );

  // --- People --------------------------------------------------------------------------------
  const users = of(schema.users);
  const person = (n: number, type: string, first: string, last: string, extra: Row = {}) => ({
    id: id(n),
    userType: type,
    email: demoEmail(`${first}.${last}@example.com`.toLowerCase()),
    firstName: first,
    lastName: last,
    dob: '2004-04-15',
    emailVerified: true,
    emailVerifiedAt: ago(60),
    twoFactorEnabled: false,
    createdAt: ago(60),
    openToRecruiting: false,
    openToMentoring: false,
    openToHiring: false,
    teamImpactAlum: false,
    collegeId: null,
    orgId: null,
    jobTitle: null,
    phone: null,
    contactEmail: null,
    linkedinUrl: null,
    hometown: null,
    major: null,
    gradYear: null,
    ...extra,
  });
  users.push(person(132, 'coach', 'Kevin', 'Shea', { dob: '1985-09-02' }));
  for (const a of ATHLETES) {
    users.push(
      person(a.n, 'athlete', a.first, a.last, {
        dob: `${a.gradYear - 22}-0${(a.n % 9) + 1}-12`,
        collegeId: a.college,
        openToRecruiting: a.open,
        openToMentoring: Boolean(a.alum),
        teamImpactAlum: false,
        contactEmail: demoEmail(`${a.first}.${a.last}@example.com`.toLowerCase()),
        phone: `+1 617 555 01${String(a.n).slice(-2)}`,
        hometown: a.hometown,
        major: a.major,
        gradYear: a.gradYear,
      }),
    );
  }

  const consent = of(schema.consentRecords);
  const visibility = of(schema.contactVisibility);
  const memberships = of(schema.memberships);
  const member = (userId: string, communityId: string, extra: Row = {}) => ({
    userId,
    communityId,
    role: 'member',
    season: SEASON,
    joinedAt: ago(50),
    source: 'signup',
    joinCodeId: null,
    addedBy: null,
    ...extra,
  });
  consent.push({
    userId: COACH_HOCKEY,
    flag: 'terms',
    value: true,
    termsVersion: TERMS_VERSION,
    createdAt: ago(60),
  });
  memberships.push(
    member(COACH_HOCKEY, C_HOCKEY, {
      role: 'coach',
      source: 'coach_invite',
      addedBy: USERS.staff.id,
    }),
  );
  for (const a of ATHLETES) {
    const u = uid(a);
    const flags = ['terms', 'family_sees:email', 'recruiter_sees:email'];
    if (a.open) flags.push('recruiter_visible');
    if (a.firstGen) flags.push(`findable_in:${C_FIRST_GEN}`);
    for (const flag of flags) {
      consent.push({
        userId: u,
        flag,
        value: true,
        termsVersion: flag === 'terms' ? TERMS_VERSION : undefined,
        createdAt: ago(55),
      });
    }
    for (const [scope, channel, visible] of [
      ['family', 'email', true],
      ['family', 'phone', false],
      ['family', 'linkedin', false],
      ['recruiter', 'email', true],
      ['recruiter', 'phone', false],
      ['recruiter', 'linkedin', false],
    ] as const) {
      visibility.push({ userId: u, scope, channel, visible });
    }
    memberships.push(member(u, a.community, { source: 'roster_import', addedBy: USERS.staff.id }));
    if (a.firstGen) memberships.push(member(u, C_FIRST_GEN));
    if (a.finance) memberships.push(member(u, C_FINANCE));
    if (a.captain) memberships.push(member(u, C_CAPTAINS));
  }

  // --- Cards ---------------------------------------------------------------------------------
  const cards = of(schema.cards);
  for (const card of cards) {
    const payload = card.payload as Row;
    if (typeof payload?.firstName === 'string' && typeof payload.lastName === 'string') {
      card.payload = { ...payload, photoUrl: portrait(payload.firstName, payload.lastName) };
    }
  }
  for (const a of ATHLETES) {
    cards.push({
      id: id(a.n + 500),
      athleteId: uid(a),
      season: '2026',
      status: 'published',
      publishedAt: ago(40 - (a.n % 20)),
      sport: a.sport,
      position: a.position,
      gradYear: a.gradYear,
      major: a.major,
      region: 'northeast',
      city: a.city,
      division: a.division,
      payload: {
        teamId: a.team,
        photoUrl: portrait(a.first, a.last),
        jerseyNumber: a.jersey,
        hometown: a.hometown,
        experience: a.experience,
        skills: a.skills,
        lookingFor: a.lookingFor,
        story: a.story ?? null,
        offers: a.alum ? 'Resume reviews and mock interviews' : null,
        hiringFor: null,
        firstName: a.first,
        lastName: a.last,
      },
    });
  }

  // --- Posts and comments --------------------------------------------------------------------
  const posts = of(schema.posts);
  const post = (
    n: number,
    authorId: string,
    communityId: string,
    hoursAgo: number,
    text: string,
    image?: string,
    kind: 'post' | 'announcement' = 'post',
  ) => {
    const imageUrl = image ? photo(image) : null;
    posts.push({
      id: id(n),
      authorId,
      communityId,
      type: kind === 'announcement' ? 'announcement' : imageUrl ? 'photo' : 'text',
      payload: { kind, text, imageUrl, official: kind === 'announcement' },
      status: 'approved',
      likeCount: 0,
      createdAt: ago(0, hoursAgo),
    });
    return id(n);
  };
  const P = {
    soccerWin: post(
      420,
      USERS.coach.id,
      C_SOCCER,
      5,
      'What a finish on Saturday: 2–1 in the 88th minute. Thank you to every family in the stands.',
      'soccer-field.jpg',
    ),
    holiday: post(
      421,
      USERS.staff.id,
      C_TEAM_IMPACT,
      9,
      'Our holiday drive is open: every team that signs up adopts a family for the season. Sign-up link in Events.',
      'trophy.jpg',
      'announcement',
    ),
    hoopsOpener: post(
      422,
      uid(athlete(122)),
      C_BASKETBALL,
      20,
      'Season opener Friday at Cousens Gym. Our Team Impact teammate is calling the starting lineup!',
      'basketball-court.jpg',
    ),
    hockeyRink: post(
      423,
      COACH_HOCKEY,
      C_HOCKEY,
      26,
      'Open skate for families this Sunday after practice. Skates are on us.',
      'hockey.jpg',
    ),
    firstGenResume: post(
      424,
      uid(athlete(129)),
      C_FIRST_GEN,
      30,
      'Resume night recap: 23 athletes, 23 sharper resumes. Next one is in January.',
      'study-desk.jpg',
    ),
    morningRun: post(
      425,
      uid(athlete(120)),
      C_CAPTAINS,
      34,
      'Captains run, 6:30am Saturday, meet at the river. Bring your teams.',
      'sunrise-run.jpg',
    ),
    financeTip: post(
      426,
      uid(athlete(123)),
      C_FINANCE,
      44,
      'Superday prep doc is in the files tab. Happy to do mock interviews this week.',
    ),
    boston: post(
      427,
      uid(athlete(130)),
      C_FIRST_GEN,
      52,
      'Moved to Cambridge for work last year. If you are interviewing in Boston, coffee is on me.',
      'boston-skyline.jpg',
    ),
    trackDay: post(
      428,
      uid(athlete(121)),
      C_SOCCER,
      60,
      'Fitness testing done. Beep test PR for the whole back line.',
      'running-track.jpg',
    ),
    stadiumTour: post(
      429,
      USERS.staff.id,
      C_TEAM_IMPACT,
      72,
      'Thank you to the 40 teams who hosted Team Impact game days this fall. Here is to the spring season.',
      'stadium.jpg',
      'announcement',
    ),
    hockeyWin: post(
      430,
      uid(athlete(125)),
      C_HOCKEY,
      80,
      'Back-to-back wins this weekend. The kids’ sign in section 3 was the loudest thing in the rink.',
    ),
    jordanCard: post(
      431,
      USERS.jordan.id,
      C_FIRST_GEN,
      90,
      'Updated my Impact Card with my summer internship. Feedback welcome!',
    ),
  };

  const comments = of(schema.comments);
  let commentN = 1320;
  const comment = (postId: string, authorId: string, hoursAgo: number, body: string) => {
    comments.push({
      id: id(commentN++),
      postId,
      authorId,
      body,
      status: 'approved',
      createdAt: ago(0, hoursAgo),
    });
  };
  comment(P.soccerWin, USERS.lisa.id, 4, 'Mateo hasn’t stopped talking about that goal.');
  comment(P.soccerWin, USERS.jordan.id, 3, 'Best crowd of the season. Thank you all!');
  comment(P.soccerWin, uid(athlete(120)), 2, 'Clean sheet next time, I promise.');
  comment(P.holiday, USERS.coach.id, 8, 'Women’s Soccer is in.');
  comment(P.holiday, uid(athlete(125)), 7, 'Hockey too. Count us in.');
  comment(P.hoopsOpener, uid(athlete(131)), 18, 'Let’s go!');
  comment(P.firstGenResume, uid(athlete(121)), 28, 'This was so helpful, thank you Jasmine.');
  comment(P.firstGenResume, USERS.sam.id, 27, 'Sign me up for January.');
  comment(P.financeTip, uid(athlete(127)), 40, 'Taking you up on the mock interview.');
  comment(
    P.boston,
    uid(athlete(126)),
    50,
    'Will message you, I am interviewing in Kendall next week.',
  );
  comment(P.jordanCard, uid(athlete(129)), 85, 'Looks great. Lead with the treasurer role.');
  comment(P.trackDay, USERS.coach.id, 58, 'Proud of this group.');

  // --- Events --------------------------------------------------------------------------------
  const events = of(schema.events);
  const event = (
    n: number,
    communityId: string,
    hostId: string,
    title: string,
    details: string,
    startsAt: Date,
    hours: number,
    location: string,
  ) => {
    events.push({
      id: id(n),
      communityId,
      hostId,
      title,
      details,
      startsAt,
      endsAt: new Date(startsAt.getTime() + hours * HOUR),
      location,
      status: 'approved',
      goingCount: 0,
      createdAt: ago(6),
    });
    return id(n);
  };
  const E = {
    opener: event(
      510,
      C_BASKETBALL,
      uid(athlete(122)),
      'Season opener vs Williams',
      'Families sit behind our bench. Lineup intro at 6:50.',
      ahead(2, 23),
      2,
      'Cousens Gym, Medford',
    ),
    skate: event(
      511,
      C_HOCKEY,
      COACH_HOCKEY,
      'Family open skate',
      'Skates and hot chocolate provided.',
      ahead(4, 19),
      2,
      'Matthews Arena, Boston',
    ),
    drive: event(
      512,
      C_TEAM_IMPACT,
      USERS.staff.id,
      'Holiday drive kickoff',
      'Meet the families your teams are adopting this season.',
      ahead(8, 22),
      2,
      'Team Impact office, Quincy',
    ),
    mocks: event(
      513,
      C_FINANCE,
      uid(athlete(123)),
      'Mock interview night',
      'Alumni from five firms. Bring a printed resume.',
      ahead(11, 23),
      2,
      'Mayer Campus Center, Tufts',
    ),
    captains: event(
      514,
      C_CAPTAINS,
      USERS.coach.id,
      'Captains council',
      'Planning spring service days across teams.',
      ahead(15, 22),
      1,
      'Online',
    ),
  };

  // --- Likes and RSVPs (the counts on posts and events follow them) --------------------------
  const everyone = [
    USERS.jordan.id,
    USERS.sam.id,
    USERS.coach.id,
    USERS.lisa.id,
    USERS.staff.id,
    ...ATHLETES.map(uid),
  ];
  const reactions = of(schema.reactions);
  const kinds = ['like', 'cheer', 'fire'] as const;
  for (const [i, p] of posts.entries()) {
    if (p.status !== 'approved') continue;
    const likers = everyone
      .filter((u, j) => u !== p.authorId && (i + j) % 3 !== 0)
      .slice(0, 4 + (i % 9));
    for (const [j, userId] of likers.entries()) {
      reactions.push({ postId: p.id, userId, kind: kinds[(i + j) % 3] });
    }
    p.likeCount = Math.max(Number(p.likeCount) || 0, likers.length);
  }

  const rsvps = of(schema.rsvps);
  const going = (eventId: string, userIds: string[], maybe: string[] = []) => {
    for (const userId of userIds)
      rsvps.push({ eventId, userId, state: 'going', respondedAt: ago(2) });
    for (const userId of maybe)
      rsvps.push({ eventId, userId, state: 'maybe', respondedAt: ago(1) });
    const e = events.find((x) => x.id === eventId);
    if (e) e.goingCount = Math.max(Number(e.goingCount) || 0, userIds.length);
  };
  going(
    E.opener,
    [122, 123, 124, 131].map((n) => uid(athlete(n))),
    [USERS.jordan.id],
  );
  going(E.skate, [COACH_HOCKEY, ...[125, 126, 127, 128, 130].map((n) => uid(athlete(n)))]);
  going(
    E.drive,
    [USERS.staff.id, USERS.coach.id, COACH_HOCKEY, uid(athlete(122)), USERS.lisa.id],
    [USERS.jordan.id],
  );
  going(E.mocks, [123, 127, 129].map((n) => uid(athlete(n))).concat(USERS.jordan.id, USERS.sam.id));
  going(E.captains, [
    USERS.coach.id,
    USERS.jordan.id,
    uid(athlete(120)),
    uid(athlete(122)),
    uid(athlete(125)),
  ]);
  going(
    id(501),
    [USERS.jordan.id, USERS.sam.id, USERS.lisa.id, uid(athlete(120)), uid(athlete(121))],
    [USERS.coach.id],
  );
  going(id(502), [USERS.lisa.id, USERS.staff.id, USERS.jordan.id]);
  going(id(503), [USERS.sam.id, uid(athlete(121)), uid(athlete(126))]);

  // --- Each persona's notifications ----------------------------------------------------------
  const notifications = of(schema.notifications);
  const notify = (
    userId: string,
    kind: string,
    actorId: string | null,
    text: string,
    targetKind: string,
    targetId: string,
    communityId: string,
    hoursAgo: number,
    read = false,
  ) => {
    // Already "sent": the push worker never picks these up.
    notifications.push({
      userId,
      kind,
      actorId,
      text,
      targetKind,
      targetId,
      communityId,
      read,
      createdAt: ago(0, hoursAgo),
      pushState: 'skipped',
      pushAttempts: 0,
      pushNextAt: ago(0, hoursAgo),
    });
  };
  for (const userId of [
    USERS.jordan.id,
    USERS.lisa.id,
    USERS.coach.id,
    USERS.noah.id,
    USERS.chris.id,
    USERS.sam.id,
  ]) {
    notify(
      userId,
      'announcement',
      USERS.staff.id,
      'Team Impact: Our holiday drive is open',
      'post',
      P.holiday,
      C_TEAM_IMPACT,
      9,
    );
  }
  notify(
    USERS.jordan.id,
    'reply',
    uid(athlete(129)),
    'Jasmine Ford replied to your post',
    'post',
    P.jordanCard,
    C_FIRST_GEN,
    85,
  );
  notify(
    USERS.jordan.id,
    'event',
    uid(athlete(123)),
    'Grace Liu added Mock interview night in Athletes in Finance',
    'event',
    E.mocks,
    C_FINANCE,
    30,
  );
  notify(
    USERS.jordan.id,
    'event',
    USERS.coach.id,
    'Dana Rivera added Captains council in Team captains',
    'event',
    E.captains,
    C_CAPTAINS,
    48,
    true,
  );
  notify(
    USERS.coach.id,
    'reply',
    USERS.lisa.id,
    'Lisa Gomez replied to your post',
    'post',
    P.soccerWin,
    C_SOCCER,
    4,
  );
  notify(
    USERS.coach.id,
    'reply',
    USERS.jordan.id,
    'Jordan Lee replied to your post',
    'post',
    P.soccerWin,
    C_SOCCER,
    3,
  );
  notify(
    USERS.lisa.id,
    'event',
    USERS.staff.id,
    'Maya Chen added Holiday drive kickoff in Team Impact',
    'event',
    E.drive,
    C_TEAM_IMPACT,
    6,
  );
  notify(
    USERS.lisa.id,
    'event',
    USERS.coach.id,
    "Dana Rivera added Home game vs Bates in Tufts Women's Soccer",
    'event',
    id(501),
    C_SOCCER,
    70,
    true,
  );
  notify(
    USERS.noah.id,
    'event',
    USERS.coach.id,
    "Dana Rivera added Home game vs Bates in Tufts Women's Soccer",
    'event',
    id(501),
    C_SOCCER,
    70,
  );
  notify(
    USERS.chris.id,
    'announcement',
    USERS.staff.id,
    'Team Impact: Thank you to the 40 teams who hosted game days',
    'post',
    P.stadiumTour,
    C_TEAM_IMPACT,
    72,
    true,
  );

  // --- Northbeam: saved searches, list entries and passes ------------------------------------
  of(schema.savedSearches).push(
    {
      orgId: NORTHBEAM,
      createdBy: USERS.elena.id,
      name: 'Economics and finance, class of 2027',
      filterJson: { major: 'Economics', classYear: 2027 },
      lastRunAt: ago(1),
    },
    {
      orgId: NORTHBEAM,
      createdBy: USERS.elena.id,
      name: 'Engineers in the Northeast',
      filterJson: { region: 'northeast', experience: 'engineer' },
      lastRunAt: ago(3),
    },
    {
      orgId: NORTHBEAM,
      createdBy: USERS.elena.id,
      name: 'Division I athletes in Boston',
      filterJson: { division: 'I', city: 'Boston' },
      lastRunAt: ago(5),
    },
  );
  const entries = of(schema.shortlistEntries);
  let entryN = 960;
  for (const n of [123, 127, 129]) {
    entries.push({
      id: id(entryN++),
      shortlistId: FALL_INTERNS,
      athleteId: uid(athlete(n)),
      addedBy: USERS.elena.id,
      addedAt: ago(4),
    });
  }
  of(schema.shortlistPasses).push(
    {
      shortlistId: FALL_INTERNS,
      athleteId: uid(athlete(124)),
      recruiterId: USERS.elena.id,
      createdAt: ago(3),
    },
    {
      shortlistId: FALL_INTERNS,
      athleteId: uid(athlete(131)),
      recruiterId: USERS.elena.id,
      createdAt: ago(3),
    },
  );

  return order.map((t) => [t, tables.get(t)!] as const);
};
