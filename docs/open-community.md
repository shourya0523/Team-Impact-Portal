# Open community (Dec 2026 product change)

Decided by the product lead on 5 Dec 2026 and implemented the same month. This replaces the
matching parts of the PRD and of the "Hard product rules" in CLAUDE.md, and is the reference for
how the open community works. Sections 1–7 are the decisions; "Implemented" at the end says where
each part lives and what was decided while building it.

**What the app is for:** a general social app for the whole Team IMPACT community; a place for each
team to stay connected; a fast way for recruiters to screen candidates.

## 1. Roles

`ROLES` becomes `staff, coach, athlete, parent, teen, recruiter, member`.

- `alumni_athlete` is gone: merged into `athlete`. Alumni is a **status**, not a role (§4).
- `alumni_mentor` is gone: becomes `member` with `team_impact_alum = true` (§4).
- `member` is the general account for anyone in the community who isn't one of the other roles
  (supporters, friends, former Team IMPACT kids, volunteers). Adults only (18+).
- Self sign-up (app): `athlete`, `parent`, `teen` (13-17, unchanged rules), `member`.
  Recruiters still sign up on the portal with a verified work-email domain. Coaches by invite,
  staff by script: unchanged.
- Data migration: `alumni_athlete` → `athlete`; `alumni_mentor` → `member` + `team_impact_alum`.

## 2. Anyone can sign up; teams stay gated

- Sign-up never requires a team. After sign-up everyone lands in the app (feed, communities,
  events, people, their card). Joining a team is an optional, separate step ("Join a team" from
  Me / Team), still by QR / join code or request, still approved by a coach.
- A team's community, roster and contacts stay members-only, exactly as now.
- Age rules unchanged: under 13 never has an account (parent runs the child profile), 13-17 is a
  `teen` with parent agreement.

## 3. Impact Cards for everyone except staff

- `hasImpactCard(role) = role !== 'staff'`. Every non-staff account gets the Card tab.
- The card face depends on the owner's role. Athletes (current and alumni): sport, class year,
  division, as today. Coaches: team(s) and coaching history. Parents, members: their story, what
  they offer, Team IMPACT alum badge. Recruiters: company and what they hire for. Use the existing
  card payload (`jsonb`); athlete-only indexed columns may be null for other roles.
- Who can read a card: the owner; staff; anyone who may read the owner as a person
  (`person.read`) once the card is published. Blocks still cut both ways.
- **Teen cards (hard rule kept):** visible only to their own team (and staff, and themselves).
  Never in search, people directory, recruiter views or card exports.
- **Recruiter views (kept):** only cards of `athlete` owners (current or alumni) that are published
  and `open_to_recruiting`. Never teens, never other roles.
- Contacts rules unchanged (teens never see athletes' contacts; recruiters see the recruiter set;
  approved parents the family set).

## 4. Alumni and mentoring

- **Alumni status is derived**: an `athlete` is alumni once their class year is over
  (`isAlumni(classYear, today)` in contracts: true from 1 July of the class year onward). Their team
  membership stays; they show with an "Alum" badge in the team, so graduates stay connected to their
  team instead of dropping off.
- New user flags (adults only, default false): `open_to_mentoring`, `open_to_hiring`. Any adult
  non-staff account can turn them on in Me.
- `team_impact_alum` (bool): a former Team IMPACT kid. Self-declared at sign-up or in Me; shown as
  a badge.
- **People directory** replaces "Browse alumni": `GET /people` with search text and filters
  `alumni`, `mentoring`, `hiring`, `teamImpactAlum`, `sport`, `city`. Shows adults only (never
  teens or children), never staff-hidden or suspended accounts, respects blocks. Recruiters do not
  get the people directory (they use search / lists).

## 5. Communities: all open, "Care & resources" is a category

- `private` is removed. Every interest community is open: anyone may join in one tap. The
  `community_join_requests` flow is removed; pending requests become memberships in the migration,
  and existing private communities become open.
- The `medical` kind is removed. It becomes `interest` with `category = 'care_resources'`
  (categories: `general`, `care_resources`). These communities are for discussing the care of
  people (the condition is always a child's) and finding resources; membership does **not** mean a
  member has a condition.
- Care & resources communities follow exactly the same rules as any interest community: anyone can
  join (teens and recruiters included), members are listed, membership shows on profiles and is
  searchable like any other community, staff can make one official, and an official one is a
  recruiter filter like any other official community.
- The medical-communities feature switch (PRD §11) is removed everywhere (env, flags endpoint,
  clients).
- Anyone but a teen can create an interest community, in either category: athletes, coaches,
  parents, members, recruiters and staff (decided 7 Dec 2026). Category never changes who can
  create, join or read.
- Recruiters may join interest communities and read them; recruiters still can't post, comment or
  Rally (read-only, as before). Team communities still need team membership.
- Moderation is unchanged. Terms cover voluntary sharing of health information (§7).
- Identity search keeps its flag, opt-in and logging; only official interest communities (of either
  category) are filters; team communities never.

## 6. Recruiter lists come first, then swipe

- A list is a screening pipeline. Creating a list = name, colour, optional note **and filters**
  (the existing recruiter search filters: class year, sport, division, region, major, and behind
  its flag official communities). Filters are editable later.
- Schema: `shortlists.filter_json jsonb not null default '{}'`; drop `is_default`; new
  `shortlist_passes (shortlist_id, athlete_id, recruiter_id, created_at)`, unique
  `(shortlist_id, athlete_id)`, FKs indexed, cascade with the list, `set null` / cascade with the
  athlete as `shortlist_entries` does.
- Quick review (app) starts by picking a list (or creating one); the deck shows only
  recruiter-visible cards matching **that list's** filters, excluding cards already on the list or
  passed for it. Swipe right = save to the list; swipe left = pass (for that list only).
- API: `GET /lists/:id/deck?cursor` → next cards; `POST /lists/:id/deck/:athleteId`
  `{ decision: 'save' | 'pass' }`. Same contract for mock and real routes.
- Portal: creating a list asks for its filters; the list page shows and edits them.

## 7. Terms

`docs/legal/terms.md` (and privacy.md where relevant) get a section: health information is never
asked for; anything a member posts about their own or their child's health or care is shared
voluntarily, visible to the community it's posted in; don't share another family's details
without consent. Flag for counsel review in `counsel-cover-note.md`.

## Rules that do NOT change

Children never log in and are visible only to their team and family; teens never see athletes'
contacts; athletes without open-to-recruiting never appear on the employer portal; extracted resume
text is untrusted until confirmed; moderation rules; staff content rules; account deletion.

## Implemented

### Where each part lives

| Part                       | Where                                                                                                                                                                                                                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roles, alumni status       | `packages/contracts/src/roles.ts` (`ROLES`, `SELF_SIGNUP_ROLES`, `hasImpactCard`, `isAlumni`); `users.ts` (`canOfferMentoringOrHiring`, `canBeTeamImpactAlum`, the `Me` flags)                                                                                                                                 |
| Visibility (cards, people) | `packages/contracts/src/policy.ts` (`person.read`, `card.read`, `recruiterVisible`, `canSeeCommunity`)                                                                                                                                                                                                         |
| Communities                | `packages/contracts/src/communities.ts` (kinds `team`, `team_impact`, `interest`; `COMMUNITY_CATEGORIES`; `canJoinCommunity`); `apps/api/src/policy/communities.ts` (`joinOutcome`, `pushTextFor`)                                                                                                             |
| People directory           | `packages/contracts/src/people.ts`; `apps/api/src/policy/people.ts` (`canUsePeopleDirectory`, `directoryVisible`, `matchesPeopleFilters`); routes `apps/api/src/routes/people.ts` and `src/mock/routes/people.ts` (`GET /people`)                                                                              |
| Recruiter lists and deck   | `packages/contracts/src/lists.ts` (list filters, `DeckPage`, `DeckDecision`); `apps/api/src/policy/recruiter.ts` (`matchesSearchFilters`, `deckEligible`, `deckDecisionProblem`); `routes/lists.ts`, `src/mock/routes/lists.ts`, `src/mock/deck.ts` (`GET /lists/:id/deck`, `POST /lists/:id/deck/:athleteId`) |
| Staff category switch      | `PUT /staff/communities/:id/category` (`routes/staff.ts`, `src/mock/routes/staff.ts`); portal `apps/portal/src/pages/staff/Communities.tsx`                                                                                                                                                                    |
| Removed                    | `community_join_requests`, `GET/POST /communities/:id/requests[/:userId]`, the `medicalCommunities` flag and `FLAG_MEDICAL_COMMUNITIES`, `shortlists.is_default`, the app's Browse alumni and card-claim screens                                                                                               |
| Migration                  | `apps/api/drizzle/0016_open_community.sql` and its down file (after main's `0015_recruiter_two_factor_on`); tested by `src/db/open-community-migration.test.ts`. Schema notes in docs/data-model.md                                                                                                            |
| Tests                      | `apps/api/src/test/open-community.test.ts` (both backends), `src/mock/open-community.test.ts`, `src/test/hard-rules.test.ts`, `src/policy/people.test.ts`, `src/policy/recruiter.test.ts`                                                                                                                      |
| App screens                | `apps/athlete/src/app`: `sign-up.tsx` (no team step), `(app)/card/*` (every role but staff), `(app)/me/index.tsx` (mentoring, hiring and alum switches), `(app)/me/people/*`, `(app)/me/communities/*`, `(app)/review/index.tsx` (pick a list), `(app)/review/deck/[id].tsx`, `(app)/lists/*`                  |
| Portal pages               | `apps/portal/src/pages/recruiter/Lists.tsx` (a new list asks for filters), `List.tsx` (shows and edits them), `Search.tsx` and `SearchFilters.tsx`; `staff/Communities.tsx` (category)                                                                                                                         |
| Legal                      | Terms `2026-12-draft.1` (voluntary health sharing, §11), privacy.md, acceptable-use.md, counsel-cover-note.md question 5                                                                                                                                                                                       |

### Decided while building

- **Recruiter cards** (company, what they hire for) are read only by their owner and staff. Other
  recruiters, even colleagues, and community members don't see them.
- **Push text.** Care & resources communities are ordinary communities, so their names appear in
  push notifications like any other community's. Only an unknown community gets the generic text.
- **Teens** may join any interest community (either category), but their name is listed only in
  their own team's member list; other communities' member lists leave them out.
- **People directory.** Staff appear in it; recruiters can't use it (403, they use search and
  lists) and are never listed in it.
- **Members** get what alumni mentors could do before (create interest communities, post, comment,
  Rally and so on).
- **Recruiters** may join interest communities of either category but stay read-only (no posts,
  comments or Rally), and are not in Team Impact's community.
- **Deck decisions** answer 204 with no body. A pass belongs to one list only: the athlete can
  still come up in the recruiter's other lists' decks.
- **Teens** may set the Team IMPACT alum flag in Me (they can't offer mentoring or hiring).
- **Acceptable use:** recruiters never use health posts or community membership in a hiring or
  recruiting decision (docs/legal/acceptable-use.md).
- **Class years.** Team join requests still use the strict current class-year range
  (`currentClassYearProblem`: this year to this year + 6). A card accepts any past class year
  (`classYearProblem`), so alumni can make one.
