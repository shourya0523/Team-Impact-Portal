<div align="center">

<img src="apps/athlete/assets/logo.png" alt="Team IMPACT logo" width="84" />

# Team Impact Portal

A community app and a recruiter and staff portal for the Team IMPACT community.

[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)](https://docs.expo.dev/)
[![React Native 0.88](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)](https://reactnative.dev/)
[![React 19 + Vite](https://img.shields.io/badge/React%2019%20%2B%20Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Fastify 5](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)](https://fastify.dev/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle-ORM-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team/)
[![Postgres 17](https://img.shields.io/badge/Postgres-17-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![pnpm + Turborepo](https://img.shields.io/badge/pnpm%20%2B%20Turborepo-F69220?logo=pnpm&logoColor=white)](https://turborepo.com/)

</div>

## What it is

The Athlete Community Platform for [Team Impact](https://www.teamimpact.org/). It has two clients
and one API:

- an **Expo app** for the whole Team IMPACT community: athletes and alumni, families, coaches,
  members and recruiters
- a **web portal** for recruiters and Team Impact staff
- a **Fastify API** on Postgres that both clients talk to

Anyone can sign up, and sign-up never needs a team. Teams stay gated: joining one is a separate step
a coach approves. Spec and tickets live in Notion (PRD, Stack decisions, Sprint board); tickets are
`TI-<n>`.

### Who it's for

| Role                   | How they get an account                              | Where they work                             |
| ---------------------- | ---------------------------------------------------- | ------------------------------------------- |
| Athlete (incl. alumni) | Self sign-up in the app                              | App: Home, Events, Team, Card, Me           |
| Parent                 | Self sign-up in the app                              | App, plus a Child tab for a child under 13  |
| Teen (13-17)           | Self sign-up with a parent's agreement               | App: Home, Events, Team, Card, Me           |
| Coach                  | By invite                                            | App: Home, Events, Team, Card, Me           |
| Member (18+)           | Self sign-up in the app (supporters, friends, alums) | App: Home, Events, Card, Me                 |
| Recruiter              | Portal sign-up with a verified work-email domain     | Portal, and the app's Review and Lists tabs |
| Team Impact staff      | Created by script (`staff:create`)                   | Portal staff tools                          |

Alumni is a status, not a role: an athlete counts as alumni from 1 July of their class year and keeps
their team membership. Children under 13 never log in; a parent runs their profile.

## Features

### Athlete app (`apps/athlete`)

- Sign-up, sign-in, email verification and password reset, with onboarding to find a team and
  request to join it, plus the parent flow for children under 13
- Joining a team by QR code (`scan`), and team screens for coaches: edit the team, show its QR code,
  add a coach, remove members
- A home feed with posts, comments, reports and notifications, and events with their own pages
- An Impact Card for every account except staff, with an editor, history, card export and resume
  upload; extracted resume text is shown only after the athlete reviews and confirms it
- Interest communities and a people directory under Me, plus privacy, safety and open-to-recruiting
  settings
- Push notifications through Expo
- For recruiters: Review (a swipe deck per list) and Lists (screening pipelines with filters)

### Portal (`apps/portal`)

- Recruiter and staff sign-in, sign-up for recruiters, email verification, password reset and
  two-factor sign-in
- Recruiters: athlete search with filters, athlete card pages, and saved lists
- Staff: moderation queue, posts, events, communities, announcements, teams, recruiters, companies
  and colleges
- System, light and dark themes; destructive actions confirm in a shared side panel

### API (`apps/api`)

- Fastify 5 with Drizzle ORM on Postgres (postgres-js); migrations in `apps/api/drizzle`
- Auth with [Better Auth](docs/auth.md) running inside the API: argon2 passwords, HttpOnly cookie
  sessions, no hosted auth provider. Product rules (age gate, recruiter domains, suspensions) live in
  its hooks in `apps/api/src/identity`. Optional Google and Apple sign-in on the API (`GOOGLE_*`,
  `APPLE_*`); the clients don't offer it yet
- Routes for session, sign-up, teams and joining, profiles, the people directory, cards, uploads,
  communities, feed, posts, events, notifications, recruiter search and lists, and staff tools
- Visibility rules in `apps/api/src/policy` (teen visibility, recruiter views, team joining, cards)
- Pre-publication [moderation](docs/moderation.md) through OpenAI's moderation endpoint
- Photo and file uploads to a private S3-compatible bucket through presigned URLs
- A resume reader (`apps/api/src/resume`): PDF text, optional OCR for photos and scans, optional
  OpenAI parsing (`RESUME_LLM`)
- Email over SMTP and push through Expo
- [Account deletion](docs/account-deletion.md)
- A mock API (`MOCK_API=1`) with fixture data and a passwordless dev sign-in, for screen work only

## Architecture

```mermaid
flowchart LR
  app["Athlete app<br/>Expo / React Native"]
  portal["Portal<br/>React + Vite"]
  contracts[["@team-impact/contracts<br/>shared Zod schemas"]]
  api["API<br/>Fastify + Better Auth + Drizzle"]
  db[("Postgres")]
  s3[("S3-compatible<br/>photo and file storage")]
  mod["OpenAI moderation"]
  mail["SMTP email"]
  push["Expo push"]
  ocr["OCR service<br/>(optional)"]

  app -- "HTTPS /api" --> api
  portal -- "HTTPS /api" --> api
  contracts -.-> app
  contracts -.-> portal
  contracts -.-> api
  api --> db
  api -- "presigned URLs" --> s3
  app -- "uploads" --> s3
  api --> mod
  api --> mail
  api --> push
  api --> ocr
```

The clients and the API share one set of Zod schemas in `packages/contracts`; there is no OpenAPI or
codegen. Design tokens in `packages/ui-tokens` are plain numbers and hex values, so they work on
native, React Native Web and the portal.

## Layout

| Path                     | What                                                               |
| ------------------------ | ------------------------------------------------------------------ |
| `apps/athlete`           | Expo (React Native) app for every role but staff                   |
| `apps/portal`            | React + Vite web portal for recruiters and staff                   |
| `apps/api`               | Fastify API, Drizzle ORM, Postgres                                 |
| `apps/mockups`           | Clickable hi-fi mockups; design reference only, not deployed       |
| `packages/contracts`     | Shared Zod schemas and types, imported by the API and both clients |
| `packages/ui-tokens`     | Design tokens shared by native, React Native Web and the portal    |
| `packages/ui-primitives` | Shared card model and card face used by the app and the portal     |
| `docs/`                  | Auth, data model, moderation, deployment, testing and legal notes  |

pnpm workspaces + Turborepo. Workspace packages ship as TypeScript source, so there is no build
step for them; import them as `@team-impact/contracts` and `@team-impact/ui-tokens`.

## Privacy and safety principles

These are hard product rules (see [CLAUDE.md](CLAUDE.md) and
[docs/open-community.md](docs/open-community.md)). Any change has to keep them true.

- **Children under 13** never log in. A parent runs their profile, and it is visible only to their
  team and family.
- **Child and teen profiles** never appear in search, recruiter views, card exports or any community
  outside their team. Teen cards are visible only to their own team, staff and themselves.
- **Teens** never see athletes' contact details.
- **Recruiters** only see published, open-to-recruiting cards of athletes (current or alumni).
  Athletes who are not open to recruiting don't appear on the portal at all. Recruiters can join and
  read interest communities but never post, comment or Rally.
- **Identity search** (filtering by an official community) is behind one feature flag, is opt-in,
  and every such search is logged. Team communities are never filters.
- **No health or diagnosis data** is ever asked for. "Care & resources" is an ordinary community
  category.
- **Moderation:** everyone's posts, comments, events and communities except Team Impact staff's are
  screened by OpenAI moderation before they appear. High-confidence flags are blocked, lower ones are
  held for staff review, and a screen error, timeout or missing key holds for review instead of
  publishing. A `sexual/minors` flag always blocks. Thresholds are the `MODERATION_*` settings
  ([docs/moderation.md](docs/moderation.md)).
- **Resume text** is untrusted data; nothing extracted is shown until the athlete confirms it.

## Getting started

Requires Node 22 and pnpm 10 (`corepack enable` picks up the pinned version; Node 25 dropped
corepack, so use `npx pnpm@10.28.0` there).

```bash
pnpm install                 # one install for everything
cp .env.example .env         # local secrets for the API
docker compose up -d         # local Postgres on :5432 (and a local S3 on :9000)

pnpm dev                     # API on :3000, portal on :5173, Expo dev server
pnpm --filter @team-impact/api db:generate   # create a migration from src/db/schema.ts
pnpm --filter @team-impact/api db:migrate    # apply migrations
pnpm seed                    # seed the database

pnpm typecheck && pnpm lint && pnpm test && pnpm build   # what CI runs
pnpm format                  # Prettier
```

Run one app: `pnpm --filter @team-impact/portal dev` (or `api`, `athlete`).

`pnpm dev` also starts the mockups app, which is a Vite app too. If it takes port 5173 first, Vite
moves the portal to 5174; the terminal shows which.

### Mock mode

```bash
pnpm dev:mock                # MOCK_API=1 DEV_OUTBOX=1: no database needed
```

The API on :3000 serves fixture data, with the portal on Vite's port and the Expo dev server
(Metro on :8081). Sign in with the passwordless dev sign-in. Mock data resets when the API
restarts. Never turn `MOCK_API` on in a deployed environment: it lets anyone sign in as any role.

## Testing

```bash
pnpm test                         # every package, stops at the first failure
pnpm turbo run test --continue    # every package, reports all failures
pnpm --filter @team-impact/api test
```

- API tests run against a throwaway Postgres when `TEST_DATABASE_URL` is set (as in CI), and fall
  back to in-memory PGlite otherwise.
- Portal screens are tested with Vitest and jsdom.
- The athlete app's test is a smoke `expo export --platform web`; its screens are checked by hand.

[docs/testing](docs/testing/README.md) maps each layer to its tests and has a guide per ticket, with
the mock personas to use for manual checks.

## Deployment

Staging runs on DigitalOcean App Platform and is described by [`.do/app.yaml`](.do/app.yaml); the
runbook is [docs/deploy-staging.md](docs/deploy-staging.md).

- The API and the portal share one hostname. The API is served under `/api` with the prefix
  stripped, the same shape as the Vite proxy in development.
- Every push to `main` deploys. Pending migrations run before the API starts
  (`apps/api/src/migrate.ts`).
- After a deploy, `.github/workflows/staging-smoke.yml` waits for staging to serve that commit and
  checks it works. When it passes, `.github/workflows/athlete-update.yml` can publish the app's
  JavaScript to the EAS Update `preview` channel (idle until set up).
- Production will deploy from a `prod` branch. Merging a `main` to `prod` PR runs
  `.github/workflows/release.yml`, which tags the commit and publishes a GitHub release. The
  production app itself is not set up yet.

## Contributing

1. Branch from `main` and open a pull request. `main` is protected: a PR needs one approval.
2. Before pushing, run `pnpm typecheck && pnpm lint && pnpm test`, and `pnpm format`.
3. Read [CLAUDE.md](CLAUDE.md) first: stack decisions, the product rules above, and the design
   system rules (tokens only, no hardcoded colours or spacing; ESLint fails them). Read
   [apps/athlete/AGENTS.md](apps/athlete/AGENTS.md) before working on the app, and add native
   dependencies with `npx expo install`, never `pnpm add`.

### CI

`.github/workflows/ci.yml` runs format check, typecheck, lint, tests and build on every PR, filtered
to packages affected by the change. API tests run against a Postgres service. The athlete app's test
is a smoke `expo export --platform web`.

## Secrets

Never commit `.env`. Staging and production read secrets from the hosting platform's secret store.
The `.env*.example` files list the variable names.
