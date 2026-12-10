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
- **Birthdates and two-factor.** `dob` is required for everyone but coaches, staff and recruiters,
  who are adults by role (`users_dob_check`, recruiters since `0014_recruiter_no_dob`). A recruiter
  always has `two_factor_enabled` (`users_recruiter_two_factor_check`, `0015_recruiter_two_factor_on`).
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
- **One live card.** At most one `published` and one `draft` card per athlete
  (`cards_one_published_key`, `cards_one_draft_key`); publishing archives the version it replaces.
  The recruiter filter indexes are partial, on published cards only.
- **One of each at a time.** One pending join request per person per team
  (`join_requests_pending_key`); one open moderation ticket per target
  (`moderation_tickets_open_target_key`), and a ticket has a `resolution` exactly when it is
  `resolved`. List names are unique within a company, ignoring case and outer spaces
  (`shortlists_org_name_key`, `0010_list_name_unique`).
- **Counters.** `posts.like_count` and `events.going_count` are kept in step with `reactions` and
  `rsvps` in the same transaction, and never go below 0.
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
    JOIN_REQUESTS ||--o{ CHILDREN : "waiting with"
    USERS ||--o{ CONSENT_RECORDS : "writes"
    USERS ||--o{ CONTACT_VISIBILITY : "sets"
    USERS ||--o{ DEVICE_TOKENS : "registers"
    USERS ||--o{ BLOCKS : "blocks / is blocked"

    USERS {
        uuid id PK
        enum user_type "athlete, member, recruiter, staff, coach, parent, teen"
        text email UK
        bool email_verified "Better Auth's flag"
        timestamptz email_verified_at
        text image "avatar URL"
        text first_name "Better Auth's name"
        text last_name
        date dob "minor status derived from this; null only for coach, staff, recruiter"
        bool two_factor_enabled "always true for recruiters"
        enum status "active, suspended"
        bool open_to_recruiting
        bool open_to_mentoring "never teen or staff"
        bool open_to_hiring "never teen or staff"
        bool team_impact_alum "badge; never staff"
        enum channel_preference "push, email, both, none"
        jsonb notification_prefs "missing keys are defaults"
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at "hidden; erased after 30 days"
        uuid college_id FK
        text hometown
        text major
        int grad_year
        text industry
        text job_title
        uuid org_id FK "verified recruiting org"
        text current_employer
        text phone
        text contact_email "shared on the card; never a login"
        text linkedin_url
    }
    BLOCKS {
        uuid id PK
        uuid blocker_id FK "unique with blocked"
        uuid blocked_id FK
        timestamptz created_at
    }
    DEVICE_TOKENS {
        uuid id PK
        uuid user_id FK
        enum platform "ios, android, web"
        text token UK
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
        uuid team_id FK "null while the join request waits"
        uuid join_request_id FK "parent's pending request"
        text first_name
        text last_initial
        smallint age "no birthdate"
        text bio
        uuid photo_media_id FK "current photo"
    }
    CONTACT_VISIBILITY {
        uuid id PK
        uuid user_id FK "unique with scope + channel"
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
        uuid logo_media_id FK "current logo"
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
        timestamptz joined_at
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
        uuid created_by FK
        timestamptz expires_at "default 1 week"
        timestamptz revoked_at
    }
    JOIN_REQUESTS {
        uuid id PK
        uuid user_id FK "role is users.user_type"
        uuid team_id FK "one pending per user and team"
        enum status "pending, approved, declined"
        smallint class_year "athletes"
        text relationship "parents"
        timestamptz requested_at
        uuid decided_by FK
        timestamptz decided_at
        text decision_note "why Team Impact declined it"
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
    TEAMS ||--o{ MEDIA : "logo"

    CARDS {
        uuid id PK
        uuid athlete_id FK "null while unclaimed; one published, one draft"
        uuid ingested_record_id FK
        text season
        int version
        enum status "draft, published, unclaimed, archived"
        smallint completeness "0-100"
        text sport "filter, indexed on published"
        text position
        int grad_year "filter, indexed on published"
        text major "filter, indexed on published"
        text region "filter, indexed on published"
        text city "filter, indexed on published"
        text division "filter, indexed on published"
        jsonb payload "everything else, incl. experience: up to 3 role/organization/period entries"
        timestamptz created_at
        timestamptz published_at "null for a draft"
        timestamptz updated_at
    }
    INGESTED_RECORDS {
        uuid id PK
        text source "unique with source_ref"
        text source_ref
        timestamptz fetched_at
        text name
        uuid college_id FK
        text years
        real match_confidence
        enum status "unmatched, matched, invited, claimed, rejected"
        uuid claimed_by_user_id FK
        text claim_token_hash UK "single-use"
        timestamptz claimed_at
    }
    MEDIA {
        uuid id PK
        uuid owner_user_id FK
        enum purpose "card_photo, child_photo, post_image, resume, team_logo"
        enum status "pending, ready, taken_down"
        uuid child_id FK "child photos only"
        uuid team_id FK "team logos only"
        text storage_key UK "upload key: the signed PUT target, never served"
        text final_key UK "checked copy: the only key read, via GET /media/:id"
        text mime_type
        int size_bytes
        timestamptz rights_affirmed_at "required on photos"
        timestamptz taken_down_at
        int width
        int height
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
    MODERATION_TICKETS ||--o{ REPORTS : "collects"
    MODERATION_TICKETS ||--o{ MODERATION_ACTIONS : "logs"
    MODERATION_ACTIONS ||--o{ MODERATION_ACTIONS : "appeal / outcome"
    USERS ||--o{ EVENTS_LOG : "emits"

    POSTS {
        uuid id PK
        uuid author_id FK
        uuid community_id FK
        enum type "text, photo, announcement"
        jsonb payload "text, image, kind, official badge, opportunity"
        enum status "pending until moderated"
        int like_count "like reactions, kept in step"
    }
    COMMENTS {
        uuid id PK
        uuid post_id FK
        uuid author_id FK
        text body
        enum status "pending until moderated"
    }
    REACTIONS {
        uuid id PK
        uuid post_id FK "unique with user + kind"
        uuid user_id FK
        enum kind "like, cheer, fire"
    }
    EVENTS {
        uuid id PK
        uuid community_id FK
        uuid host_id FK
        text title
        text details
        timestamptz starts_at
        timestamptz ends_at
        text location
        enum status "pending until moderated"
        int going_count "going RSVPs, kept in step"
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
        enum push_state "pending, sent, skipped, failed"
        int push_attempts
        timestamptz push_next_at "push outbox: when the worker may next try"
    }
    RSVPS {
        uuid id PK
        uuid event_id FK "unique with user"
        uuid user_id FK
        enum state "going, maybe, not_going"
        timestamptz checked_in_at "unused: check-in descoped"
        timestamptz responded_at
    }
    MODERATION_TICKETS {
        uuid id PK
        enum target_type "one open ticket per target"
        uuid target_id
        text preview
        text_array flags "categories the screen flagged"
        enum status "open, resolved"
        enum resolution "remove, dismiss; set iff resolved"
        timestamptz resolved_at
    }
    REPORTS {
        uuid id PK
        uuid reporter_id FK
        uuid ticket_id FK
        enum target_type
        uuid target_id
        text reason
        text note "reporter's words, staff only"
        enum severity "low, medium, high"
        enum state "open, actioned, dismissed"
    }
    MODERATION_ACTIONS {
        uuid id PK
        uuid actor_id FK "null = classifier"
        enum target_type
        uuid target_id
        enum action
        uuid parent_action_id FK
        uuid ticket_id FK
        text reason
        jsonb content_snapshot
    }
    EVENTS_LOG {
        uuid id PK
        uuid user_id FK "who did it; null = system"
        text event "TRACKED_EVENTS in contracts"
        uuid subject_id FK "who it was about"
        jsonb properties
        timestamptz occurred_at "pruned after the retention window"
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
    ORGS ||--o{ RECRUITER_NOTES : "keeps"
    USERS ||--o{ RECRUITER_NOTES : "noted on"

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
        uuid id PK
        uuid org_id FK
        uuid created_by FK
        text name
        jsonb filter_json
        timestamptz last_run_at
        jsonb last_result_ids
    }
    SHORTLISTS {
        uuid id PK
        uuid org_id FK
        text name "unique per org, ignoring case and outer spaces"
        uuid created_by FK
        jsonb filter_json "the list's search filters; its deck"
        text color "hex; null = default"
        text note "what the list is for"
        timestamptz updated_at
    }
    SHORTLIST_ENTRIES {
        uuid id PK
        uuid shortlist_id FK "unique with athlete"
        uuid athlete_id FK "null = profile withdrawn"
        uuid added_by FK
        timestamptz added_at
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
    RECRUITER_NOTES {
        uuid id PK
        uuid org_id FK "company-wide, not per list"
        uuid athlete_id FK "cascade; never shown to the athlete"
        uuid author_id FK "null once the author is gone"
        text body
        timestamptz created_at "newest is the latest note"
    }
```

## Sign-in (TI-101, Better Auth)

Better Auth uses `users` itself as its user table, and adds four tables of its own
(`db/schema/auth.ts`, migrations `0004_better_auth` and `0013_two_factor`). Everything stays in our
Postgres.

- `users` loses `password_hash`. Passwords (argon2) live in `auth_accounts`, one row per way of
  signing in; email and password is `provider_id = 'credential'`. The migration copies every
  existing hash across before dropping the column, so seeded and existing accounts keep working.
- `users` gains `email_verified` (Better Auth's flag; `email_verified_at` still records when),
  `image` (avatar URL) and `updated_at`. Better Auth's `name` is `first_name`.
- `auth_sessions`: one row per signed-in device. Deleting the row ends the session at once.
- `auth_verifications`: short-lived values behind emailed links, such as password resets.
- `auth_two_factors` (`0013_two_factor`): one row per user (unique `user_id`) who set up an
  authenticator app. `secret` (the TOTP key) and `backup_codes` are encrypted with the session
  secret (`SESSION_SECRET`); `verified` turns true when the first code is confirmed;
  `failed_verification_count` and `locked_until` lock the second step after repeated wrong codes.
  `users.two_factor_enabled` says whether sign-in asks for a second step at all (an emailed code, or
  the app's code once set up); it is always true for recruiters.
- All four cascade on user deletion, so the 30-day erasure job removes them too.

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
- Enum values TI-4 left open (membership role/source, org tier, reaction kinds,
  report severity) are first guesses; change them in `schema/enums.ts`.

## Seeds

`pnpm --filter @team-impact/api db:seed` loads the mock API's fixtures (`src/db/seed/fixtures.ts`),
with the same ids, so Postgres and `MOCK_API=1` start from the same world. `db:seed:bulk` loads the
large Faker dataset (`src/db/seed/bulk.ts`) for performance work. Join requests seed `class_year`
and `relationship` (the requester's role is their `users.user_type`), lists seed `color` and
`note`, and a recruiter's title goes in `users.job_title`. Post kind, official badge and
opportunity have no columns yet: they sit in `posts.payload` until the real routes need them.
