# Data model

The schema TI-14 implements: the TI-4 v2 model (PRD v2, see the TI-4 v2 validation doc) plus PRD
v2.1 team onboarding (TI-148/TI-149), PRD v2.3 communities (migration `0003_communities`),
Better Auth's tables (TI-101, migration `0004_better_auth`) and the real API's phase 0 gaps
(migration `0006_schema_gaps`, see docs/real-api-migration.md), two-factor sign-in (migration
`0013_two_factor`) and the open community (migration `0016_open_community`,
docs/open-community.md). **38 tables.** Source of truth is
`apps/api/src/db/schema/`; this page explains it. If you change the schema, update the diagrams here.

## How the count gets to 38

| Step                                                                                                 | Tables |
| ---------------------------------------------------------------------------------------------------- | ------ |
| Original TI-4 model                                                                                  | 23     |
| + `device_tokens`, `shortlist_notes` (first TI-4 pass)                                               | 25     |
| + `children`, `join_codes`, `join_requests`, `blocks`, `org_domains`, `contact_visibility` (TI-4 v2) | 31     |
| − `seats`, `contact_requests` (gone in PRD v2)                                                       | 29     |
| + `coach_invites` (PRD v2.1); `schools` renamed `colleges`                                           | 30     |
| + `community_join_requests`, `notifications` (PRD v2.3); `groups` renamed `communities`              | 32     |
| + `auth_sessions`, `auth_accounts`, `auth_verifications` (TI-101, Better Auth)                       | 35     |
| + `moderation_tickets`, `recruiter_notes` (real API phase 0, migration `0006_schema_gaps`)           | 37     |
| + `auth_two_factors` (migration `0013_two_factor`)                                                   | 38     |
| − `community_join_requests`, + `shortlist_passes` (open community, `0016_open_community`)            | **38** |

Identity-search auditing is an `events_log` event (`search.identity_filter`), not its own table.
Event names and properties are defined once, in `packages/contracts/src/analytics.ts`.

## Rules the schema enforces

- **No health data, no minor flag.** No column stores a condition, diagnosis, injury or `is_minor`.
  Minor status is derived from `users.dob`. There is no medical community kind: a care & resources
  community is an ordinary open `interest` community with `category = care_resources`.
- **Roles.** `user_type` is athlete, member, recruiter, staff, coach, parent or teen. There is no
  alumni role: an athlete is an alum from 1 July of their class year (`isAlumni` in contracts).
  `member` is the general adult account (supporters, volunteers, former Team IMPACT kids).
- **People directory switches.** `open_to_mentoring` and `open_to_hiring` are never true for teens or
  staff (`users_open_to_check`); `team_impact_alum` is never true for staff
  (`users_team_impact_alum_check`).
- **Children never log in and have no birthdate.** They are rows in `children` (age only), owned
  by a parent user, never rows in `users`.
- **Consent is history, not a boolean.** `consent_records` is append-only; a flag's current value is
  its newest row.
- **Seasons.** `memberships.season` and `cards.season` let roster dedupe (TI-36) resolve one athlete
  across years. Cards are versioned (`season`, `version`).
- **Moderation first.** `posts`, `comments`, `events` and `communities` default to
  `status = pending`, so nothing appears until moderation sets it. Team Impact staff content is
  written approved (no pre-publication review). Everyone else's is screened by OpenAI first: not
  flagged is approved, flagged with lower confidence stays pending for staff, flagged with high
  confidence is blocked and never approved; a failed screen leaves it pending (CLAUDE.md).
- **Community shape.** Every community is open: there are no private communities and no join
  requests. Check constraints: a `team` community has a `team_id` and no other kind does; only an
  `interest` community can be `official` or have a `category` other than `general`. Interest names
  are unique ignoring case (across both categories) among communities not removed.
- **Uploads (TI-111).** A client PUTs to `media.storage_key` through a signed URL that stays valid
  for 5 minutes. On `POST /uploads/:id/complete` the API copies that object server side to a fresh
  `final_key` no signed URL ever pointed at, checks the copy (content type, size, magic bytes) and,
  if it passes, records `final_key`, sets `status = ready` and deletes the upload object; if it
  fails, both objects are deleted and the upload stays pending. Reads, staff takedown and account
  erasure use `final_key` (the last two delete both keys), so a later PUT to the upload key never
  changes what is served. Completing again is a no-op. A check constraint: `ready` needs a
  `final_key`.
- **Every foreign key has an index**; the users soft-delete (`deleted_at`) has a partial index for the
  30-day erasure job.
- **Deletion.** Setting `users.deleted_at` hides an account at once; a scheduled job hard-deletes it
  with cascade after 30 days (TI-79). Foreign keys cascade for things a person owns and `set null`
  for records that outlive them (who invited, who decided, shortlist entries → "profile withdrawn").

Rules that live in the access layer, not the schema: child and teen profiles never appear in search,
recruiter views, card exports or any community outside their team; teens never see athletes'
contacts; `open_to_recruiting` requires a published card; only official interest communities with
a member's `recruiter_search_opt_in` can be a recruiter filter, behind the feature flag; recruiters
join no community; teens and recruiters never appear in the people directory.

## Identity, teams and communities

```mermaid
erDiagram
    COLLEGES ||--o{ TEAMS : "has"
    COLLEGES ||--o{ USERS : "attended by"
    TEAMS ||--o| COMMUNITIES : "backs"
    TEAMS ||--o{ COACH_INVITES : "invites coaches"
    TEAMS ||--o{ JOIN_CODES : "QR codes"
    TEAMS ||--o{ JOIN_REQUESTS : "receives"
    TEAMS ||--o{ CHILDREN : "includes"
    USERS ||--o{ CHILDREN : "parents"
    USERS ||--o{ MEMBERSHIPS : "holds"
    COMMUNITIES ||--o{ MEMBERSHIPS : "contains"
    JOIN_CODES ||--o{ MEMBERSHIPS : "resulted in"
    USERS ||--o{ JOIN_REQUESTS : "submits"
    USERS ||--o{ CONSENT_RECORDS : "writes"
    USERS ||--o{ CONTACT_VISIBILITY : "sets"
    USERS ||--o{ DEVICE_TOKENS : "registers"
    USERS ||--o{ BLOCKS : "blocks / is blocked"

    USERS {
        uuid id PK
        enum user_type "athlete, member, recruiter, staff, coach, parent, teen"
        text email UK
        date dob "minor status derived from this"
        enum status "active, suspended"
        bool open_to_recruiting
        bool open_to_mentoring "never teen or staff"
        bool open_to_hiring "never teen or staff"
        bool team_impact_alum "badge; never staff"
        enum channel_preference
        timestamptz deleted_at "hidden; erased after 30 days"
        uuid college_id FK
        uuid org_id FK "verified recruiting org"
        text current_employer
        text phone
        text linkedin_url
    }
    CONSENT_RECORDS {
        uuid id PK
        uuid user_id FK
        text flag
        bool value
        text terms_version
        timestamptz created_at "append-only"
    }
    CHILDREN {
        uuid id PK
        uuid parent_user_id FK
        uuid team_id FK
        text first_name
        smallint age "no birthdate"
        text bio
        uuid photo_media_id FK "current photo"
    }
    CONTACT_VISIBILITY {
        uuid user_id FK
        enum scope "family, recruiter"
        enum channel "phone, email, linkedin"
        bool visible
    }
    COLLEGES {
        uuid id PK
        text name UK "managed list"
        text region
    }
    TEAMS {
        uuid id PK
        uuid college_id FK
        text sport
        enum gender "unique with college + sport"
        text division
        text display_name
        text color "optional hex"
        text about
        enum status "invited, live, archived"
    }
    COACH_INVITES {
        uuid id PK
        uuid team_id FK
        text email
        text token_hash UK
        uuid invited_by FK
        timestamptz expires_at
        timestamptz accepted_at
        timestamptz revoked_at
    }
    COMMUNITIES {
        uuid id PK
        enum kind "team, team_impact, interest"
        enum category "general, care_resources (interest only)"
        text name
        text about
        uuid team_id FK "team kind only"
        bool official "staff-set, interest only"
        enum status "pending until moderated"
        uuid created_by FK
    }
    MEMBERSHIPS {
        uuid id PK
        uuid user_id FK
        uuid community_id FK
        enum role "member, coach, admin"
        text season "e.g. 2025-26"
        enum source
        bool recruiter_search_opt_in "official interest only"
        uuid join_code_id FK
        uuid added_by FK "coach who added a coach"
    }
    JOIN_CODES {
        uuid id PK
        uuid team_id FK
        text code UK "the QR token"
        text short_code UK "read out by the coach"
        text label
        enum lifetime "tonight, day, week"
        timestamptz expires_at "default 1 week"
        timestamptz revoked_at
    }
    JOIN_REQUESTS {
        uuid id PK
        uuid user_id FK
        uuid team_id FK
        enum status "pending, approved, declined"
        uuid decided_by FK
    }
```

## Cards, media and alumni

```mermaid
erDiagram
    USERS ||--o{ CARDS : "owns versions"
    INGESTED_RECORDS ||--o{ CARDS : "pre-built for"
    INGESTED_RECORDS }o--o| USERS : "claimed by"
    COLLEGES ||--o{ INGESTED_RECORDS : "rosters"
    USERS ||--o{ MEDIA : "uploads"
    CHILDREN ||--o{ MEDIA : "photos of"

    CARDS {
        uuid id PK
        uuid athlete_id FK "null while unclaimed"
        uuid ingested_record_id FK
        text season
        int version
        enum status "draft, published, unclaimed, archived"
        smallint completeness "0-100"
        text sport "indexed filter"
        int grad_year "indexed filter"
        text major "indexed filter"
        text region "indexed filter"
        text city "indexed filter"
        text division "indexed filter"
        jsonb payload "everything else, incl. experience: up to 3 role/organization/period entries"
    }
    INGESTED_RECORDS {
        uuid id PK
        text source
        text source_ref
        text name
        uuid college_id FK
        enum status
        uuid claimed_by_user_id FK
        text claim_token_hash UK "single-use"
    }
    MEDIA {
        uuid id PK
        uuid owner_user_id FK
        enum purpose "card_photo, child_photo, post_image, resume"
        enum status "pending, ready, taken_down"
        uuid child_id FK "child photos only"
        text storage_key UK "upload key: the signed PUT target, never served"
        text final_key UK "checked copy: the only key read, via GET /media/:id"
        text mime_type
        int size_bytes
        timestamptz rights_affirmed_at "required on photos"
        timestamptz taken_down_at
        enum parse_status "nothing shown until confirmed"
        jsonb parsed_payload
    }
```

## Community and safety

```mermaid
erDiagram
    COMMUNITIES ||--o{ POSTS : "holds"
    USERS ||--o{ POSTS : "writes"
    POSTS ||--o{ COMMENTS : "has"
    POSTS ||--o{ REACTIONS : "has"
    COMMUNITIES ||--o{ EVENTS : "hosts"
    USERS ||--o{ NOTIFICATIONS : "receives"
    EVENTS ||--o{ RSVPS : "collects"
    USERS ||--o{ REPORTS : "files"
    MODERATION_ACTIONS ||--o{ MODERATION_ACTIONS : "appeal / outcome"
    USERS ||--o{ EVENTS_LOG : "emits"

    POSTS {
        uuid id PK
        uuid author_id FK
        uuid community_id FK
        enum type "text, photo, announcement"
        jsonb payload
        uuid image_media_id FK "unique: one post per photo upload"
        enum status "pending until moderated"
    }
    COMMENTS {
        uuid id PK
        uuid post_id FK
        uuid author_id FK
        enum status "pending until moderated"
    }
    EVENTS {
        uuid id PK
        uuid community_id FK
        uuid host_id FK
        text details
        timestamptz starts_at
        timestamptz ends_at
        enum status "pending until moderated"
    }
    NOTIFICATIONS {
        uuid id PK
        uuid user_id FK
        enum kind "join_approved, reply, event, announcement, warning"
        uuid actor_id FK "null = Team Impact"
        text text
        enum target_kind "post, event, community"
        uuid target_id
        uuid community_id FK "hidden once unseeable"
        bool read
    }
    RSVPS {
        uuid event_id FK
        uuid user_id FK
        enum state
    }
    REPORTS {
        uuid id PK
        uuid reporter_id FK
        enum target_type
        uuid target_id
        enum severity
        enum state
    }
    MODERATION_ACTIONS {
        uuid id PK
        uuid actor_id FK "null = classifier"
        enum action
        uuid parent_action_id FK
        jsonb content_snapshot
    }
    EVENTS_LOG {
        uuid id PK
        uuid user_id FK "who did it; null = system"
        text event "TRACKED_EVENTS in contracts"
        uuid subject_id FK "who it was about"
        jsonb properties
    }
```

## Employer side

```mermaid
erDiagram
    ORGS ||--o{ ORG_DOMAINS : "verified domains"
    ORGS ||--o{ USERS : "recruiters"
    ORGS ||--o{ SAVED_SEARCHES : "owns"
    ORGS ||--o{ SHORTLISTS : "shares"
    SHORTLISTS ||--o{ SHORTLIST_ENTRIES : "contains"
    SHORTLISTS ||--o{ SHORTLIST_PASSES : "deck passes"
    SHORTLIST_ENTRIES ||--o{ SHORTLIST_NOTES : "has"
    USERS ||--o{ SHORTLIST_ENTRIES : "listed as"
    USERS ||--o{ SHORTLIST_PASSES : "passed"

    ORGS {
        uuid id PK
        text name
        enum tier "standard, premium"
        enum status "active, suspended"
    }
    ORG_DOMAINS {
        uuid org_id FK
        text domain UK
    }
    SAVED_SEARCHES {
        uuid org_id FK
        jsonb filter_json
        jsonb last_result_ids
    }
    SHORTLISTS {
        uuid id PK
        uuid org_id FK
        jsonb filter_json "the list's search filters; its deck"
    }
    SHORTLIST_ENTRIES {
        uuid shortlist_id FK
        uuid athlete_id FK "null = profile withdrawn"
        enum status "active, withdrawn"
    }
    SHORTLIST_PASSES {
        uuid shortlist_id FK "unique with athlete"
        uuid athlete_id FK "cascade"
        uuid recruiter_id FK "null once the recruiter is gone"
    }
    SHORTLIST_NOTES {
        uuid shortlist_entry_id FK
        uuid author_id FK
        text body
    }
```

## Sign-in (TI-101, Better Auth)

Better Auth uses `users` itself as its user table, and adds three tables of its own
(`db/schema/auth.ts`, migration `0004_better_auth`). Everything stays in our Postgres.

- `users` loses `password_hash`. Passwords (argon2) live in `auth_accounts`, one row per way of
  signing in; email and password is `provider_id = 'credential'`. The migration copies every
  existing hash across before dropping the column, so seeded and existing accounts keep working.
- `users` gains `email_verified` (Better Auth's flag; `email_verified_at` still records when),
  `image` (avatar URL) and `updated_at`. Better Auth's `name` is `first_name`.
- `auth_sessions`: one row per signed-in device. Deleting the row ends the session at once.
- `auth_verifications`: short-lived values behind emailed links, such as password resets.
- All three cascade on user deletion, so the 30-day erasure job removes them too.

## Decisions beyond the TI-4 doc

Small calls made while implementing, flagged for review:

- `schools` → `colleges` everywhere (`users.college_id`, `ingested_records.college_id`), per
  PRD v2.1.
- `users` gains `first_name`, `last_name` (signup collects them) and `open_to_recruiting`.
- `groups` became `communities` in `0003_communities` (PRD v2.3). Kinds map team → team,
  platform → team_impact, affinity → interest; college and org groups had no equivalent and were
  dropped. Network-wide posts (`posts.visibility = network`) now live in the Team Impact community.
  The down migration is lossy where the old model has no slot (see its header).
- Team Impact's community has no membership rows for ordinary users: everyone but recruiters is in
  it, so the access layer treats it as joined.
- `events` gains `status`, since events go through moderation too.
- `join_codes` gains `code`, the value the QR encodes.
- `cards` gains `ingested_record_id`, and `athlete_id` is nullable, so an alumni card can exist
  before it is claimed.
- `ingested_records.claim_proof` is `claim_token_hash`: the hash of the single-use claim token.
- Open community (`0016_open_community`, docs/open-community.md): `alumni_athlete` users became
  `athlete`, `alumni_mentor` users became `member` with `team_impact_alum`; the nullable
  `mentoring` / `hiring` columns became `open_to_mentoring` / `open_to_hiring` (kept for adults);
  medical communities became interest communities in the care & resources category (one whose name
  clashes with a live interest community is renamed "<name> (2)", "(3)", ...); pending community
  join requests became memberships and the table and `private` went; `shortlists.is_default` gave
  way to `filter_json`, and `shortlist_passes` records athletes passed in a list's deck. The down
  migration is lossy (members come back as `alumni_mentor`; see its header).
- Enum values TI-4 left open ( membership role/source, org tier, reaction kinds,
  report severity) are first guesses; change them in `schema/enums.ts`.

## Seeds

`pnpm --filter @team-impact/api db:seed` loads the mock API's fixtures (`src/db/seed/fixtures.ts`),
with the same ids, so Postgres and `MOCK_API=1` start from the same world. `db:seed:bulk` loads the
large Faker dataset (`src/db/seed/bulk.ts`) for performance work. Fixture fields with no column yet
(join request role and class year, list colour, note and sharing, recruiter title, post kind and
opportunity, which sit in `posts.payload`) are added as the real routes need them.
