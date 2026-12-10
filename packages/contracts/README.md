# @team-impact/contracts

Zod 4 schemas for every API request and response, following the PRD (Notion). The API validates
with them; the Expo app and the portal import their types and a few pure helpers. Change a schema and every package that
relies on the old shape stops compiling, so breaking changes surface in CI the same day instead of
in production.

| File                   | What                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `common.ts`            | Ids, timestamps, colours, audiences, pagination, `ApiError`                          |
| `roles.ts`             | Roles, sign-up roles, age bands, `hasImpactCard`, `isAlumni`                         |
| `auth.ts`              | Login, sign-up, coach invite acceptance, recruiter sign-up, terms acceptance         |
| `users.ts`             | `UserSummary`, `Me`, notification prefs, mentoring / hiring / Team IMPACT alum flags |
| `colleges.ts`          | The managed college list                                                             |
| `teams.ts`             | Teams, coach invites, members                                                        |
| `join-requests.ts`     | Team join requests (athlete, parent, teen)                                           |
| `qr-codes.ts`          | Team join QR codes                                                                   |
| `cards.ts`             | Impact Card fields, audience views, resume ingest                                    |
| `contacts.ts`          | Contact details and who they're shared with                                          |
| `posts.ts`             | Posts, announcements, sponsor opportunities, comments                                |
| `events.ts`            | Events and RSVPs                                                                     |
| `communities.ts`       | Communities (team, Team Impact, interest), categories, recruiter-search opt-in       |
| `people.ts`            | People directory query and listing (`GET /people`)                                   |
| `companies.ts`         | Partner companies, email domains, recruiters                                         |
| `lists.ts`             | Recruiter lists with their filters, notes, the per-list deck                         |
| `moderation.ts`        | Moderation status and reports                                                        |
| `analytics.ts`         | Tracked event names and properties (`events_log`)                                    |
| `policy.ts`            | Who can see and do what: pure `can(actor, action, target)` shared by API and clients |
| `signup.ts`            | Children, pending children, QR join codes (`codeFromScan`)                           |
| `team.ts`              | Coach roster, family contacts, removing members                                      |
| `profiles.ts`          | Person, teen and child profiles, child bios                                          |
| `community-members.ts` | Community member listings (`GET /communities/:id/members`)                           |
| `search.ts`            | Recruiter search filters and the identity-search log                                 |
| `safety.ts`            | Reports, blocks, hidden accounts, recruiter list writes                              |
| `staff-tools.ts`       | Suspensions and the staff moderation log                                             |
| `notifications.ts`     | In-app notification kinds, prefs and items                                           |
| `consent.ts`           | Append-only consent history (`consent_records`)                                      |
| `legal.ts`             | Terms versions and the legal text accepted at sign-up (TI-107)                       |
| `uploads.ts`           | Media purposes, upload requests and responses (TI-111)                               |
| `health-text.ts`       | Guard that refuses health or diagnosis details in free text                          |
| `flags.ts`             | Feature flags the clients read at start-up (`/config/flags`)                         |
| `session.ts`           | Dev sign-in (mock API only) and sign-out                                             |
| `health.ts`            | `GET /health` response                                                               |

## Conventions

- Each schema and its type share a name: `export const Team = z.object(...)` and
  `export type Team = z.infer<typeof Team>`. Requests are `CreateXRequest`, `UpdateXRequest` and so on.
- Types describe what's on the wire: timestamps are ISO strings, not `Date`. Query schemas coerce
  strings, so their exported type is `z.input` (what a client sends).
- Request schemas carry the rules (lengths, formats, cross-field checks) and the user-facing messages.
  Response schemas mostly just describe shape.
- **Response schemas are allow-lists.** The API parses every response through its route's schema
  (`apps/api/src/zod.ts`), so fields a schema doesn't list never leave the server. Privacy rules are
  separate schemas per audience, not optional fields: teens get `CardFace`, which has no contact
  details; staff get `TeamQrCodeHistoryEntry`, which has no token.
- Rules that need the database or the viewer's role (a teen posting outside their team, a recruiter
  opening a card that isn't open to recruiting) belong in the API. Doc comments on the schemas say
  where those apply.
- Adding an optional request field or a response field is safe. Renaming, removing or narrowing
  anything is breaking, so let the type errors guide the fix in each app.

Clients import the types plus a few pure helpers (policy checks such as `canPostIn`, `codeFromScan`,
`canExportCard`), so Zod is bundled with them.
