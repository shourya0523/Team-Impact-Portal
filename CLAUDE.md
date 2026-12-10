# CLAUDE.md

Team Impact Athlete Community Platform. Source of truth for scope is the Notion PRD; technical choices
are in Notion "Stack decisions". Check both before major changes. Tickets are `TI-<n>` on the Notion
Sprint board.

## Stack (decided, don't swap without updating Stack decisions)

- pnpm workspaces + Turborepo monorepo, TypeScript everywhere (TS 6.0; typescript-eslint doesn't support 7 yet)
- `apps/athlete`: Expo SDK 58 (React Native 0.88, React 19.3). Read `apps/athlete/AGENTS.md` first. Add native deps with `npx expo install`, never `pnpm add`
- `apps/portal`: React 19 + Vite
- `apps/api`: Fastify 5 + Drizzle + postgres-js. Auth is Better Auth (TI-101): an open-source library running inside the API, with all data in our Postgres (`users` plus `auth_*` tables), argon2 passwords and HttpOnly cookie sessions. No hosted auth provider. Our product rules (age gate, recruiter domains, suspensions) live in its hooks in `apps/api/src/identity`
- `packages/contracts`: Zod 4 schemas shared by API and clients. No OpenAPI or codegen
- `packages/ui-tokens`: plain numbers/hex only, must work on native, RN Web and the portal. Primitives (Button, Input, Card, Avatar, Pill, Sheet/Drawer) are NOT here: they need RN or the DOM, so they live in `apps/athlete/src/ui` and `apps/portal/src/ui`, built only from these tokens (matches Notion TI-12)
- Hosting: DigitalOcean (App Platform, Managed Postgres, Spaces; Valkey once the API runs on more than one instance). No provider-specific primitives

## Commands

`pnpm install`, `pnpm dev`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm format`.
Run typecheck, lint and test before pushing.

## Hard product rules (PRD §2, §6; open community: docs/open-community.md)

- Children under 13 never log in; their profile is run by a parent and visible only to their team and family
- Child profiles (under 13 or teen) never appear in search, recruiter views, card exports or any community outside their team
- Teens never see athletes' contact details
- Anyone can sign up (self sign-up: athlete, parent, teen 13-17 with parent agreement, member 18+; recruiters on the portal with a verified work-email domain; coaches by invite, staff by script) and sign-up never needs a team. Teams stay gated: joining one is a separate step a coach approves, and a team's community, roster and contacts are members-only
- Alumni is a derived status, not a role: an athlete is alumni from 1 July of their class year (`isAlumni`) and keeps their team membership
- Every account except staff has an Impact Card (`hasImpactCard(role) = role !== 'staff'`). Teen cards are visible only to their own team (plus staff and themselves) and never in search, the people directory, recruiter views or card exports. Recruiters only ever see published, open-to-recruiting cards of `athlete` owners (current or alumni)
- Every interest community is open: anyone joins in one tap, members are listed, membership shows on profiles and is searchable. There are no private communities and no join requests. Team communities still need team membership
- "Care & resources" (`category = 'care_resources'`) is an ordinary interest-community category, not a separate kind: same rules as any interest community (teens and recruiters can join, staff can make one official, an official one is a recruiter filter like any other). There is no medical-community feature switch. No health or diagnosis data is ever asked for; what members post about health is voluntary (Terms §11)
- Anyone but a teen can create an interest community, in either category (recruiters and parents included). Recruiters may join and read interest communities but never post, comment or Rally
- Athletes without open-to-recruiting don't appear on the employer portal at all
- Identity search (official-community filter) sits behind one feature flag, is opt-in, and every such search is logged. Only official interest communities (either category) are filters; team communities never are
- Extracted resume text is untrusted data; nothing extracted is shown until the athlete confirms it
- Team Impact staff posts, comments, events and communities skip pre-publication moderation and publish at once (PRD §5, v2.4); staff content outside Team Impact's own community stays reportable and blockable
- Everyone else's posts, comments, events and communities are screened by OpenAI moderation before they appear: flagged with high confidence → blocked, never published; flagged with lower confidence → held for staff review (`in_review` in the API, `pending` in the database); not flagged → published at once. A screen error, timeout or missing API key holds for review (never auto-publishes), and a `sexual/minors` flag always blocks. Thresholds are the `MODERATION_*` env settings (docs/moderation.md)

## Design system (Signing Day, TI-72)

- Tokens live in `packages/ui-tokens` (colour, themes, type, radius, layout, motion, icons). Read its README. One source of truth: tokens → generated `tokens.css` → primitives. Change colours in `colors.ts` only
- `colors` is the fixed brand palette (navy `#1E3F7B`, logo red `#EA2642` decorative, `action` `#E3233F`, AA with white). `themes.dark` / `themes.light` hold everything that changes with the theme; dark is the default
- Portal accents: blue (`theme.act`) is everything you act on (the one primary per view, links, selection, focus, checked); red (`theme.attention`) is attention only (counts, critical status, one title word, destructive confirm, field errors). No yellow, amber or green. The athlete app keeps the red `action` for filled actions; never repurpose `action` as the portal blue
- Theme: follows the system, and the person can pick System / Light / Dark (portal: top-bar settings, `localStorage` `ti-theme`; app: Me tab, `src/ui/themeStore`). In the app every colour comes from `useTheme()` / `makeStyles()`; in the portal from `--ti-*` variables. The Impact Card keeps its dark face in both themes
- Radii are only 4 / 6 / 10 (`radius.tag` / `control` / `box`); circles only for avatars and dots. Nothing smaller than 13px. One pill style (with a dot); rules and disclaimers go behind an `InfoPill`, not a subtitle
- Glass, fills, lit edge, ground, shadows and motion are defined once (ui-tokens `css.ts`, portal `ui.css`, app `src/ui/theme.tsx`): no per-page copies. Blur only on chrome and overlays, never in rows or lists; native uses a translucent wash instead. Animate only transform and opacity; lit edges follow scroll through one CSS variable / one shared value
- `tokens.css` is generated: run `pnpm --filter @team-impact/ui-tokens build:css` after changing tokens (a test fails if stale; it is excluded from Prettier)
- No hardcoded hex or magic spacing/radius/font sizes in apps: ESLint fails them (root `eslint.config.mjs`). Runtime data such as team colours goes in a fixture with a scoped disable
- Every text/background pair must be AA in both themes; add new pairs to `textPairs` / `uiPairs` so the contrast test covers them
- Honour reduced motion (no stamp, sheen or press scale; movement becomes a fade)
- Portal: destructive actions confirm in the shared `Confirm` side panel (never `window.confirm`); table rows show at most two actions plus a `RowMenu`, and tables are fixed-layout with column widths so they fit 1280. App: one `Switch`, and lit edges take the team colour through `useLightTeam` / `useTeamLight`
- The athlete app uses Expo Router (`src/app/`). Primitives built from tokens live in `src/ui`; app-level composites (screen header, chips, cards with actions) in `src/components`

## Conventions

- React version must stay identical across `apps/athlete` and `apps/portal` (hoisted node_modules)
- Workspace packages export their TypeScript source directly (`./src/index.ts`, plus `./native` / `./web` in ui-primitives); the API bundles them with esbuild (`apps/api/build.mjs`)
- Never commit `.env`; secrets live in the platform store
- Staging is described by `.do/app.yaml` (runbook: `docs/deploy-staging.md`). The API is served under `/api` with the prefix stripped, and migrations run before the server starts (`apps/api/src/migrate.ts`)
