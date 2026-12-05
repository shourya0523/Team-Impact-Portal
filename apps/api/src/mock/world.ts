import {
  type CalendarEvent,
  can,
  contactAudience,
  recruiterVisible,
  type CardFace,
  type CardWithContact,
  type Community,
  consentFlags,
  type ContactSharing,
  type FeatureFlags,
  type FeedScope,
  type IdentitySearchLogEntry,
  type Me,
  type NotificationPrefs,
  type Post,
  type RecruiterList,
  type RecruiterListDetail,
  type RecruiterNote,
  type SharedContact,
  type StaffCommunity,
  type TeamSummary,
  type TrackedEvent,
} from '@team-impact/contracts';
import { eventRow } from '../events-log';
import { holdEverything, type Screen } from '../moderation';
import { teenOutsideTeam } from '../policy';
import { COMMENTS, DEFAULT_PREFS } from './activity';
import type { MockComment, MockDevice, MockNotification, MockPush, MockRsvp } from './activity';
import * as fx from './fixtures';
import {
  byRecency,
  heuristic,
  type HeuristicParams,
  PILOT_RANKING,
  pageOf,
  rank,
  type Scorer,
} from './feed';
import type { MockCard, MockCommunity, MockEvent, MockList, MockPost, MockUser } from './fixtures';
import { actorOf, cardFacts, communityFacts } from './policy';
import { createProfileState } from './profiles';
import { newSignupState } from './signup';
import { newStaffToolsState } from './staff-tools';
import {
  initialCoachInvites,
  initialQrCodes,
  type MockChild,
  type MockCoachInvite,
  type MockQrCode,
} from './team';
import { hiddenFor, type MockBlock, type MockReport } from './safety';
import type { MockEmail } from './outbox';
import type { MockUpload } from './uploads';

/** One row of consent history (see `MockWorld.consentRecords`). */
export interface MockConsentRecord {
  userId: string;
  flag: string;
  value: boolean;
  recordedAt: string;
}

/** A feed page request: the route's query, plus the time for tests that need a fixed one. */
type PageRequest = { cursor?: string; limit: number; now?: string };

/**
 * The mock API's state and visibility rules. Each test or server gets its own copy, so writes
 * (sign-in, join requests, staff actions) never leak between them.
 *
 * The rules mirror CLAUDE.md's hard product rules so the clients are built against the right
 * shapes from day one; the real access layer replaces this.
 */
export class MockWorld {
  readonly users = structuredClone(fx.ALL_USERS);
  readonly communities = structuredClone(fx.COMMUNITIES);
  readonly posts = structuredClone(fx.POSTS);
  readonly events = structuredClone(fx.EVENTS);
  readonly cards = structuredClone(fx.CARDS);
  readonly lists = structuredClone(fx.LISTS);
  readonly tickets = structuredClone(fx.TICKETS);
  readonly joinRequests = structuredClone(fx.JOIN_REQUESTS);
  readonly teamMembers = structuredClone(fx.TEAM_MEMBERS);
  readonly identitySearches: IdentitySearchLogEntry[] = [];
  /** Child profiles parents run: never users, never accounts. They leave with their parent. */
  readonly children: MockChild[] = structuredClone(fx.CHILDREN);
  /** Recruiters waiting on staff (`./signup.ts`). */
  readonly signup = newSignupState();
  // Posting, events and notifications (see activity.ts).
  readonly comments: MockComment[] = structuredClone(COMMENTS);
  readonly rallies: { postId: string; userId: string }[] = [];
  readonly rsvps: MockRsvp[] = [];
  readonly notifications: MockNotification[] = [];
  readonly notificationPrefs = new Map<string, NotificationPrefs>();
  /** Phones registered for push, and the pushes sent to them (nothing leaves the mock). */
  readonly devices: MockDevice[] = [];
  readonly pushOutbox: MockPush[] = [];
  /** Children, card drafts, pending resumes and card history (profiles area). */
  readonly profiles = createProfileState(this.cards);
  /** Coaches edit their team and a first coach makes it live, so each world has its own copy. */
  readonly teams = structuredClone(fx.TEAMS);
  /** Team QR codes and coach invites (`./team.ts`). */
  readonly qrCodes: MockQrCode[] = initialQrCodes();
  readonly coachInvites: MockCoachInvite[] = initialCoachInvites();
  /** Email the mock "sent" (`./outbox.ts`); real email sending replaces it. */
  readonly outbox: MockEmail[] = [];
  // Staff-managed records (safety area), copied so staff tools can write to them.
  readonly colleges = structuredClone(fx.COLLEGES);
  readonly companies = structuredClone(fx.COMPANIES);
  readonly notes = structuredClone(fx.NOTES);
  // Trust and safety (./safety.ts): reports hide items for their reporter; blocks cut both ways.
  readonly reports: MockReport[] = [];
  readonly blocks: MockBlock[] = [];
  /** Uploaded files and their state, kept in memory (`./uploads.ts`). */
  readonly uploads: MockUpload[] = [];
  /**
   * Append-only consent history, like `consent_records`: every privacy choice gets a timestamped
   * row and none is ever edited. Write through `recordConsent`.
   */
  readonly consentRecords: MockConsentRecord[] = [];
  /** Suspended accounts and the moderation action log (`./staff-tools.ts`). */
  readonly staffTools = newStaffToolsState();
  /** What the real routes write to events_log, checked the same way (`track()`, src/events-log.ts). */
  readonly eventsLog: (ReturnType<typeof eventRow> & { occurredAt: string })[] = [];
  private nextId = 5000;

  /** Whether `/dev/outbox` is served and sent email printed (DEV_OUTBOX, `./outbox.ts`). */
  readonly devOutbox: boolean;
  /**
   * Screens each new post, comment, event and community (`../moderation.ts`). By default nothing
   * is screened and everything waits for staff.
   */
  readonly screen: Screen;

  constructor(
    readonly flags: FeatureFlags,
    { devOutbox = false, screen = holdEverything }: { devOutbox?: boolean; screen?: Screen } = {},
  ) {
    this.devOutbox = devOutbox;
    this.screen = screen;
    this.consentRecords.push(...fx.fixtureConsent().map((r) => ({ ...r, value: true })));
  }

  newId = () => fx.id(this.nextId++);

  /**
   * Records a privacy choice going from `previous` to `next`. Nothing changes, nothing is recorded,
   * so callers never add duplicate history.
   */
  recordConsent = (userId: string, flag: string, previous: boolean, next: boolean) => {
    if (previous === next) return;
    this.consentRecords.push({ userId, flag, value: next, recordedAt: new Date().toISOString() });
  };

  /** The mock's `track()`: throws on an event the contract refuses, like the real one. */
  track = (userId: string | null, events: TrackedEvent | readonly TrackedEvent[]) => {
    const list: readonly TrackedEvent[] = 'name' in events ? [events] : events;
    const occurredAt = new Date().toISOString();
    this.eventsLog.push(...list.map((event) => ({ ...eventRow(userId, event), occurredAt })));
  };

  user = (userId: string) => this.users.find((u) => u.id === userId);

  teamIdsOf = (userId: string) =>
    this.teamMembers.filter((m) => m.userId === userId).map((m) => m.teamId);

  me = (u: MockUser): Me => ({
    ...fx.summaryOf(u),
    email: u.email,
    teamIds: this.teamIdsOf(u.id),
    notificationPrefs: this.notificationPrefs.get(u.id) ?? DEFAULT_PREFS,
    createdAt: u.createdAt,
  });

  teamSummary = (teamId: string): TeamSummary => {
    const team = this.teams.find((t) => t.id === teamId)!;
    const { id, name, college, sport, gender, division, color, logoUrl } = team;
    return { id, name, college, sport, gender, division, color, logoUrl };
  };

  // Communities ----------------------------------------------------------------------------------

  /**
   * Team Impact's own community, where announcements go. There is exactly one: nobody can create,
   * remove or merge one. The database doesn't enforce that yet (its unique index covers interest
   * and medical names only), so the real route needs a partial unique index or a seeded id.
   */
  teamImpact = () => this.communities.find((c) => c.kind === 'team_impact')!;

  /** Membership as the member sees it; null if `u` isn't in it. */
  private membership = (c: MockCommunity, u: MockUser) => {
    if (c.kind === 'team') {
      const m = this.teamMembers.find((tm) => tm.teamId === c.teamId && tm.userId === u.id);
      return m ? { joinedAt: m.joinedAt } : null;
    }
    // Everyone but recruiters belongs to Team Impact's community; recruiters only read it.
    if (c.kind === 'team_impact') return u.role === 'recruiter' ? null : { joinedAt: u.createdAt };
    const m = c.members.find((cm) => cm.userId === u.id);
    return m
      ? { joinedAt: m.joinedAt, recruiterSearchOptIn: m.recruiterSearchOptIn ?? false }
      : null;
  };

  private memberCount = (c: MockCommunity) => {
    if (c.kind === 'team') return this.teamMembers.filter((m) => m.teamId === c.teamId).length;
    if (c.kind === 'team_impact') return this.users.filter((u) => u.role !== 'recruiter').length;
    return c.members.length;
  };

  /** Whether `u` may see the community exists: listed, openable, its name shown. */
  canSeeCommunity = (c: MockCommunity, u: MockUser): boolean =>
    can(actorOf(this, u), 'community.see', communityFacts(this, c, u));

  /** Whose posts and events reach `u`'s feed: their communities, plus what recruiters may read. */
  readsCommunity = (c: MockCommunity, u: MockUser): boolean =>
    can(actorOf(this, u), 'community.read', communityFacts(this, c, u));

  community = (c: MockCommunity, u: MockUser): Community => {
    const base = {
      id: c.id,
      name: c.name,
      about: c.about,
      memberCount: this.memberCount(c),
      moderation: c.moderation,
      createdAt: c.createdAt,
    };
    const mine = this.membership(c, u);
    const joined = mine && { joinedAt: mine.joinedAt };
    switch (c.kind) {
      case 'team':
        return { ...base, kind: 'team', teamId: c.teamId, myMembership: joined };
      case 'team_impact':
        return { ...base, kind: 'team_impact', myMembership: joined };
      case 'medical': {
        // Only the creator is told it's theirs: the creator is always a member (PRD §5).
        const made = this.userMade(c, u);
        const createdBy = c.createdById === u.id ? made.createdBy : null;
        return { ...base, kind: 'medical', ...made, createdBy, myMembership: joined };
      }
      case 'interest':
        return {
          ...base,
          kind: 'interest',
          ...this.userMade(c, u),
          official: c.official,
          myMembership: mine && {
            joinedAt: mine.joinedAt,
            recruiterSearchOptIn: mine.recruiterSearchOptIn ?? false,
          },
        };
    }
  };

  private userMade = (c: MockCommunity & { createdById: string }, u: MockUser) => {
    if (c.kind !== 'medical' && c.kind !== 'interest') throw new Error('not user-made');
    const request = c.requests.find((r) => r.userId === u.id);
    return {
      createdBy: fx.summaryOf(this.user(c.createdById)!),
      private: c.private,
      myJoinRequest: request ? { requestedAt: request.requestedAt } : null,
    };
  };

  staffCommunity = (c: MockCommunity, staff: MockUser): StaffCommunity => ({
    community: this.community(c, staff),
    recruiterSearchOptInCount:
      c.kind === 'interest' ? c.members.filter((m) => m.recruiterSearchOptIn).length : null,
  });

  /**
   * Communities whose posts and events reach `u`'s home feed and events list: every one they read,
   * medical and private ones included (PRD v2.3). Private ones only ever reach members.
   */
  private homeCommunities = (u: MockUser) =>
    new Map(this.communities.filter((c) => this.readsCommunity(c, u)).map((c) => [c.id, c]));

  feed = (u: MockUser, asOf?: string): Post[] => this.postsIn(this.homeCommunities(u), u, asOf);

  /** One community's own feed, for its members (and recruiters, in official ones). */
  communityFeed = (c: MockCommunity, u: MockUser, asOf?: string): Post[] =>
    this.readsCommunity(c, u) ? this.postsIn(new Map([[c.id, c]]), u, asOf) : [];

  /**
   * A teen's name only ever shows in the community of a team they're on (CLAUDE.md hard rules):
   * not another team's, and not their old team's once a coach removes them. Posting and
   * commenting already enforce this; reads check again so nothing that slipped in can leak.
   * The rule itself is shared with the real routes (`src/policy/teen-visibility.ts`).
   */
  teenOutsideTeam = (authorId: string, c: MockCommunity) => {
    const author = this.user(authorId);
    // Only a teen's teams matter, so nobody else's are looked up.
    if (author?.role !== 'teen') return false;
    return teenOutsideTeam(
      { role: author.role, teamIds: this.teamIdsOf(author.id) },
      { kind: c.kind, teamId: c.kind === 'team' ? c.teamId : null },
    );
  };

  /**
   * Whether `u` sees post `p` in `c`, a community they read: approved, or their own while it waits
   * for review ("Waiting for review"); never a teen's outside their team; never one a block or
   * their own report hides.
   */
  private canSeePost = (p: MockPost, c: MockCommunity, u: MockUser) =>
    (p.moderation === 'approved' || (p.moderation === 'in_review' && p.authorId === u.id)) &&
    !this.teenOutsideTeam(p.authorId, c) &&
    !hiddenFor(this, u, p);

  /**
   * Approved comment counts and `u`'s rallies for a set of posts, one pass over each list rather
   * than one per post. `posts` must already be ones `u` can see (`canSeePost`); this only counts.
   *
   * Kept simple on purpose: the mock stores comments and rallies as flat arrays with no index by
   * post, so this reads every comment and rally in the world, not just those on `posts`. Fine at
   * fixture size; an index would have to be kept in step with every write. The real API should
   * only touch these posts' rows: one grouped count per post (`comments_post_created_idx`) and
   * the viewer's rallies on them.
   */
  private engagement = (
    posts: MockPost[],
    communityOf: (p: MockPost) => MockCommunity,
    u: MockUser,
  ) => {
    const inPost = new Map(posts.map((p) => [p.id, communityOf(p)]));
    const commentCounts = new Map<string, number>();
    for (const k of this.comments) {
      const c = inPost.get(k.postId);
      if (!c || k.moderation !== 'approved' || this.teenOutsideTeam(k.authorId, c)) continue;
      commentCounts.set(k.postId, (commentCounts.get(k.postId) ?? 0) + 1);
    }
    const rallied = new Set(
      this.rallies.filter((r) => r.userId === u.id && inPost.has(r.postId)).map((r) => r.postId),
    );
    return { commentCounts, rallied };
  };

  /** A stored post in the shape the API returns. */
  private toPost = (
    p: MockPost,
    c: MockCommunity,
    { commentCounts, rallied }: ReturnType<MockWorld['engagement']>,
  ): Post => {
    const { authorId, communityId, opportunity, ...rest } = p;
    void authorId;
    void communityId;
    const shared = {
      ...rest,
      author: fx.summaryOf(this.user(p.authorId)!),
      community: { id: c.id, name: c.name, kind: c.kind },
      imageUrl: p.imageUrl ?? null,
      commentCount: commentCounts.get(p.id) ?? 0,
      likedByMe: rallied.has(p.id),
    };
    return p.kind === 'opportunity'
      ? { ...shared, kind: 'opportunity', opportunity: opportunity! }
      : { ...shared, kind: p.kind };
  };

  /**
   * How feeds rank posts: the pilot heuristic (`PILOT_RANKING` in `./feed.ts`) unless changed. The
   * tuning script swaps in other settings to compare them; null is plain newest first.
   */
  ranking: HeuristicParams | null = structuredClone(PILOT_RANKING);

  /** The stored posts `u` sees in `readable` (communities they read), and how to score them. */
  private visibleIn = (readable: Map<string, MockCommunity>, u: MockUser) => {
    const communityOf = (p: MockPost) => readable.get(p.communityId)!;
    const visible = this.posts.filter(
      (p) => readable.has(p.communityId) && this.canSeePost(p, communityOf(p), u),
    );
    return { visible, communityOf, scorer: this.scorerFor(visible, communityOf, u) };
  };

  /**
   * The heuristic scores engagement, so it counts comments for every visible post, not just the
   * page (the page's own counts for the response come from `shape`). Newest first needs none.
   */
  private scorerFor = (
    visible: MockPost[],
    communityOf: (p: MockPost) => MockCommunity,
    u: MockUser,
  ): Scorer => {
    if (!this.ranking) return byRecency;
    const { commentCounts } = this.engagement(visible, communityOf, u);
    return heuristic(this.ranking, (postId) => commentCounts.get(postId) ?? 0);
  };

  /** Stored posts in the shape the API returns, counting comments and rallies for these only. */
  private shape = (posts: MockPost[], communityOf: (p: MockPost) => MockCommunity, u: MockUser) => {
    const counts = this.engagement(posts, communityOf, u);
    return posts.map((p) => this.toPost(p, communityOf(p), counts));
  };

  /** Every post `u` sees in `readable`, in feed order as of `asOf`. Routes page via `feedPage`. */
  postsIn = (
    readable: Map<string, MockCommunity>,
    u: MockUser,
    asOf = new Date().toISOString(),
  ): Post[] => {
    const { visible, communityOf, scorer } = this.visibleIn(readable, u);
    return this.shape(rank(visible, communityOf, scorer, asOf), communityOf, u);
  };

  /**
   * One page of the posts `u` sees in `readable`. Only the page's posts are counted and shaped.
   * Null for a cursor that isn't valid for this feed (the route answers 400).
   */
  private pageIn = (
    readable: Map<string, MockCommunity>,
    u: MockUser,
    feed: string,
    { cursor, limit, now = new Date().toISOString() }: PageRequest,
  ): { items: Post[]; nextCursor: string | null } | null => {
    const { visible, communityOf, scorer } = this.visibleIn(readable, u);
    const page = pageOf(visible, communityOf, { feed, cursor, limit, now }, scorer);
    return page && { items: this.shape(page.posts, communityOf, u), nextCursor: page.nextCursor };
  };

  /**
   * One page of `u`'s home feed, or the part of it `scope` picks (the app's chips). Each scope is
   * its own feed (`home:team`), so a cursor from one chip is refused on another.
   */
  feedPage = (u: MockUser, { scope = 'all', ...request }: PageRequest & { scope?: FeedScope }) => {
    const home = this.homeCommunities(u);
    const inScope =
      scope === 'all'
        ? home
        : new Map([...home].filter(([, c]) => (c.kind === 'team') === (scope === 'team')));
    return this.pageIn(inScope, u, scope === 'all' ? 'home' : `home:${scope}`, request);
  };

  /** One page of a community's own feed: empty for anyone who doesn't read it. */
  communityFeedPage = (c: MockCommunity, u: MockUser, request: PageRequest) =>
    this.pageIn(this.readsCommunity(c, u) ? new Map([[c.id, c]]) : new Map(), u, c.id, request);

  /** One post as `u` reads it in `c`, or undefined if they can't. Callers check `u` reads `c`. */
  postView = (p: MockPost, c: MockCommunity, u: MockUser): Post | undefined =>
    p.communityId === c.id && this.canSeePost(p, c, u)
      ? this.toPost(
          p,
          c,
          this.engagement([p], () => c, u),
        )
      : undefined;

  /**
   * Join an interest or medical community. Team communities follow the team and everyone is
   * already in Team Impact's. Returns an error message, or null on success.
   */
  join = (c: MockCommunity, u: MockUser): string | null => {
    if (c.kind !== 'interest' && c.kind !== 'medical')
      return 'This community can’t be joined directly';
    if (!can(actorOf(this, u), 'community.join', { kind: c.kind }) || c.moderation !== 'approved') {
      return 'You can’t join this community';
    }
    if (c.members.some((m) => m.userId === u.id)) return null;
    if (c.private) {
      // A request the creator approves, like a team's join request.
      if (!c.requests.some((r) => r.userId === u.id)) {
        c.requests.push({ userId: u.id, requestedAt: new Date().toISOString() });
      }
      return null;
    }
    c.members.push({
      userId: u.id,
      joinedAt: new Date().toISOString(),
      recruiterSearchOptIn: false,
    });
    return null;
  };

  /** Requests waiting on a private community's creator; null if `u` isn't the creator. */
  communityJoinRequests = (c: MockCommunity, u: MockUser) => {
    if ((c.kind !== 'interest' && c.kind !== 'medical') || c.createdById !== u.id) return null;
    return c.requests.map((r) => ({
      user: fx.summaryOf(this.user(r.userId)!),
      requestedAt: r.requestedAt,
    }));
  };

  /** The creator approves or declines one request. Returns an error message, or null. */
  decideJoin = (
    c: MockCommunity,
    u: MockUser,
    userId: string,
    decision: 'approve' | 'decline',
  ): string | null => {
    if ((c.kind !== 'interest' && c.kind !== 'medical') || c.createdById !== u.id) {
      return 'Only the creator decides who joins';
    }
    const request = c.requests.find((r) => r.userId === userId);
    if (!request) return 'No such request';
    c.requests = c.requests.filter((r) => r !== request);
    if (decision === 'approve') {
      c.members.push({ userId, joinedAt: new Date().toISOString(), recruiterSearchOptIn: false });
    }
    return null;
  };

  /**
   * Why `u` can't set "recruiters can find me through this community", or null if they can:
   * official interest communities only, for athletes with a published card. Changes nothing, so a
   * batch can be checked in full before any of it is applied.
   */
  findableProblem = (c: MockCommunity, u: MockUser, findable: boolean): string | null => {
    if (c.kind !== 'interest' || !c.official)
      return 'Only official communities can make you findable';
    if (!c.members.some((m) => m.userId === u.id)) return 'Join the community first';
    const card = this.cards.find((k) => k.face.athleteId === u.id);
    if (findable && !card?.visibility.published) return 'Publish your Impact Card first';
    return null;
  };

  /** Sets the opt-in and records the change. Returns `findableProblem`'s error, or null. */
  setFindable = (c: MockCommunity, u: MockUser, findable: boolean): string | null => {
    const problem = this.findableProblem(c, u, findable);
    if (problem) return problem;
    const member = c.members.find((m) => m.userId === u.id)!;
    this.recordConsent(
      u.id,
      consentFlags.findableIn(c.id),
      member.recruiterSearchOptIn ?? false,
      findable,
    );
    member.recruiterSearchOptIn = findable;
    return null;
  };

  /** Approved events in `u`'s communities, plus their own while they wait for review. */
  eventsFor = (u: MockUser): CalendarEvent[] => {
    const readable = this.homeCommunities(u);
    return this.events
      .filter((e) => readable.has(e.communityId))
      .filter(
        (e) => e.moderation === 'approved' || (e.moderation === 'in_review' && e.hostId === u.id),
      )
      .filter(
        (e) => !hiddenFor(this, u, { id: e.id, authorId: e.hostId, communityId: e.communityId }),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((e) => this.calendarEvent(e, readable.get(e.communityId)!, u));
  };

  calendarEvent = (e: MockEvent, c: MockCommunity, u: MockUser): CalendarEvent => {
    const { hostId, communityId, ...rest } = e;
    void communityId;
    return {
      ...rest,
      host: fx.summaryOf(this.user(hostId)!),
      community: { id: c.id, name: c.name, kind: c.kind },
      myRsvp: this.rsvps.find((r) => r.eventId === e.id && r.userId === u.id)?.status ?? null,
    };
  };

  // Cards ----------------------------------------------------------------------------------------

  cardFace = (card: MockCard): CardFace => {
    const { teamId, ...face } = card.face;
    return { ...face, team: teamId ? this.teamSummary(teamId) : null };
  };

  /** On the employer portal at all: a published card, open to recruiting, of an athlete. */
  recruiterCanSee = (card: MockCard) => recruiterVisible(cardFacts(this, card, null));

  /** Whether `u` may read this card at all, blocks included (search, lists). */
  canReadCard = (card: MockCard, u: MockUser) =>
    can(actorOf(this, u), 'card.read', cardFacts(this, card, u));

  private static share = (
    contact: MockCard['contact'],
    sharing: ContactSharing,
  ): SharedContact => ({
    ...(sharing.email && contact.email ? { email: contact.email } : {}),
    ...(sharing.phone && contact.phone ? { phone: contact.phone } : {}),
    ...(sharing.linkedin && contact.linkedinUrl ? { linkedinUrl: contact.linkedinUrl } : {}),
  });

  /** A card as `u` may see it, with only the contacts shared with them; null if they can't. */
  cardFor = (athleteId: string, u: MockUser): CardWithContact | null => {
    const card = this.cards.find((c) => c.face.athleteId === athleteId);
    if (!card) return null;
    const face = this.cardFace(card);
    const none: ContactSharing = { email: false, phone: false, linkedin: false };
    const facts = cardFacts(this, card, u);
    const actor = actorOf(this, u);
    if (!can(actor, 'card.read', facts)) return null;
    const all: ContactSharing = { email: true, phone: true, linkedin: true };
    const sharing = {
      owner: all,
      recruiters: card.visibility.recruitersSee,
      families: card.visibility.familiesSee,
      none,
    }[contactAudience(actor, facts)];
    return { ...face, contact: MockWorld.share(card.contact, sharing) };
  };

  // Lists ----------------------------------------------------------------------------------------

  /** Every list at the recruiter's company: lists and notes are shared company-wide. */
  listsFor = (u: MockUser) => this.lists.filter((l) => l.companyId === u.companyId);

  /**
   * On the employer portal now, and not across a block with `u`; anyone else on a list reads "no
   * longer available" to them. Per viewer, since colleagues share a list but each has their own
   * blocks.
   */
  private available = (athleteId: string, u: MockUser) => {
    const card = this.cards.find((c) => c.face.athleteId === athleteId);
    return !!card && this.canReadCard(card, u);
  };

  private summaryOrNull = (userId: string | null) => {
    const user = userId ? this.user(userId) : undefined;
    return user ? fx.summaryOf(user) : null;
  };

  /** The company's latest note on an athlete, whoever wrote it, even if they've since left. */
  private latestNote = (athleteId: string, companyId: string): RecruiterNote | null => {
    const note = this.notes
      .filter((n) => n.athleteId === athleteId && n.companyId === companyId)
      .at(-1);
    return note
      ? { id: note.id, athleteId, author: note.author, text: note.text, createdAt: note.createdAt }
      : null;
  };

  list = (l: MockList, u: MockUser): RecruiterList => ({
    id: l.id,
    companyId: l.companyId,
    name: l.name,
    color: l.color,
    note: l.note,
    owner: this.summaryOrNull(l.ownerId),
    athleteCount: l.entries.filter((e) => this.available(e.athleteId, u)).length,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  });

  listDetail = (l: MockList, u: MockUser): RecruiterListDetail => ({
    ...this.list(l, u),
    entries: l.entries.map((e) => {
      const base = { id: e.id, addedBy: this.summaryOrNull(e.addedById), addedAt: e.addedAt };
      if (!this.available(e.athleteId, u)) return { ...base, available: false as const };
      return {
        ...base,
        available: true as const,
        card: this.cardFor(e.athleteId, u)!,
        latestNote: this.latestNote(e.athleteId, l.companyId),
      };
    }),
  });
}

export type { MockUser };
