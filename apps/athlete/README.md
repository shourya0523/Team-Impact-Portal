# Athlete app

The athlete app (Expo SDK 58) uses **Expo Router**. It is the mobile app for the whole Team IMPACT
community (docs/open-community.md): every role but staff signs in here. Screens follow the hi-fi
wireframes and are built from the design tokens; `components/Placeholder.tsx` is left on only the
routes that have no real screen yet.

- **Source of the sitemap:** the "Team Impact hi-fi wireframes" design artifact
  (claude.ai/artifact/LuJVQiAtjENgNBTSq4Bpsf), page **Mobile app**. The Recruiter portal and Staff
  portal pages are web-only and live in `apps/portal`.
- **Roles:** `Role` from `@team-impact/contracts`.
- **Sign-in:** Better Auth email and password against the real API, or the dev role picker
  against the mock API (see "Which sign-in" below).

## Running it

```bash
cd apps/athlete
npx expo start          # normal app (or from the repo root: pnpm --filter @team-impact/athlete dev)
pnpm demo:card          # opens straight into the athlete card demo
```

Always start Expo **from `apps/athlete`**. From the repo root it can't find the app, and it
creates a stray `tsconfig.json` and `.expo/` there.

### Which sign-in

The API decides, so the same build works against both: the mock API (`pnpm dev:mock`,
`MOCK_API=1`) reports `devSignIn: true` in `/config/flags` and the app signs in through the
`/dev-sign-in` picker. Against the real API it uses Better Auth email and password
(`docs/auth.md`): `/sign-in`, `/check-email`, `/verified`, `/forgot-password`, `/reset-password`,
and the sign-up account step calls `POST /api/auth/sign-up/email`. On iOS and Android the session cookie is kept in `expo-secure-store` and sent as a `cookie` header;
on web the browser's HttpOnly cookie is used. Real mode needs the API running on the database,
with `ATHLETE_APP_URL` set so emailed links open the app.

### On a physical phone

The app calls the API at `EXPO_PUBLIC_API_URL`, default `http://localhost:3000`. That works on web
and the iOS Simulator, but on a phone `localhost` is the phone itself ("Could not connect to the
server"). To test on a phone, point everything at your Mac's address (`ipconfig getifaddr en0`):

1. `apps/athlete/.env.local`: `EXPO_PUBLIC_API_URL=http://<your-ip>:3000`. Expo only reads env
   files from `apps/athlete`, and bakes `EXPO_PUBLIC_*` in at bundle time, so restart with
   `npx expo start -c`.
2. Root `.env`: `CORS_ORIGINS=http://localhost:5173,http://localhost:8081,http://<your-ip>:8081`,
   then restart `pnpm dev:mock` (env files are only read at startup).
3. On web, open `http://<your-ip>:8081` yourself; `w` opens `localhost`. The session cookie is
   `SameSite=Lax`, so a page on `localhost` calling the API on the IP never sends it and every
   request answers "Sign in first".

Both files are gitignored and personal to your machine. Update them when your IP changes.

## How Expo Router reads the folders

Routes are **files**. There's no route table anywhere. A file's path under `src/app/` is its URL:

| File                             | URL           | Notes                                                           |
| -------------------------------- | ------------- | --------------------------------------------------------------- |
| `src/app/welcome.tsx`            | `/welcome`    | the file's `export default` is the screen                       |
| `src/app/index.tsx`              | `/`           | `index` = the folder's own page                                 |
| `src/app/(app)/events/index.tsx` | `/events`     | `(app)` adds nothing to the URL (see below)                     |
| `src/app/(app)/events/[id].tsx`  | `/events/123` | `[id]` matches any value; read it with `useLocalSearchParams()` |
| `src/app/_layout.tsx`            | not a page    | wraps every screen in its folder and the folders below it       |

Some names are special:

- **`_layout.tsx` is a frame, not a page.** It renders around every screen in its folder and the
  folders below it. Layouts nest, so a screen is drawn inside every layout on its path (see
  [Layouts](#layouts-frames-around-screens)).
- **`(name)/` is a route group.** It's a normal folder that groups files and can have its own
  `_layout.tsx`, but it **doesn't appear in the URL**. `(app)/` holds the signed-in screens, so its
  layout (the tab bar plus the sign-in check) only wraps them, while URLs stay clean (`/home`, not
  `/app/home`). Screens outside it (`welcome`, `sign-up`, `onboarding/*`) get no tab bar.
- **Only routes go in `src/app/`.** Shared code lives elsewhere in `src/`: `components/`,
  `navigation/`, `demos/`, `types/`.

## Layouts: frames around screens

A layout returns a **navigator**, which marks where the current screen goes and draws the UI around
it. The navigators are prebuilt, so you don't write the header, back button or tab bar yourself:

| Navigator                          | What it draws around the screen                                                         |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `<Slot />` (`expo-router`)         | nothing; put your own UI (e.g. a custom nav bar) around it                              |
| `<Stack />` (`expo-router`)        | a top header with the title, plus a back button whenever there's a screen to go back to |
| `<Tabs />` (`expo-router/js-tabs`) | the bottom tab bar, one button per tab                                                  |

Opening `/card/upload` while signed in draws three layouts, outside in:

```
┌─ _layout.tsx ─────────────────────────────┐  root: providers, Stack with headers off
│ ┌─ (app)/_layout.tsx ───────────────────┐ │  Tabs: redirects to /welcome if signed out
│ │ ┌─ card/_layout.tsx ────────────────┐ │ │  Stack: header + back button
│ │ │  ‹ Back        upload             │ │ │
│ │ │      card/upload.tsx  (screen)    │ │ │
│ │ └───────────────────────────────────┘ │ │
│ │  Home  Events  Team  Card  Me         │ │  ← the tab bar
│ └───────────────────────────────────────┘ │
└───────────────────────────────────────────┘
```

- **Back** pops `upload` and shows `card/index.tsx`, without touching the tab bar.
- **Switching tabs** keeps each tab's stack, so returning to Card shows Upload again.
- **Without `card/_layout.tsx`**, the seven `card/` screens would each become a separate tab, with
  no header or back button. The tab Stack is what makes them one tab.
- **`child/` has its own `<Stack />` layout**, like every other tab, so the child's profile
  (`child/profile/[id].tsx`) opens inside the Child tab with a back button.

Headers and back buttons come from `<Stack />` by default. Titles are currently the route names
(`index`, `compose`) because no screen sets one. The back button is drawn by the platform (the iOS
and Android navigation bar), and by React Navigation's `HeaderBackButton` on web, so it's not
in this repo. Change them through options, never by editing library code:

```tsx
<Stack>
  <Stack.Screen name="index" options={{ title: 'Home' }} />
  <Stack.Screen name="compose" options={{ title: 'New post', headerBackTitle: 'Feed' }} />
</Stack>
```

`headerShown: false` hides a navigator's own header. The root layout uses it so signed-out screens
have none, and `(app)/_layout.tsx` uses it so the tab bar doesn't add a second header above each
tab's Stack. `headerLeft: () => <MyButton />` replaces the back button with your own component.

## Folder map

```
src/
├── app/
│   ├── _layout.tsx           root: gesture root + RoleProvider + Stack
│   ├── index.tsx             "/" (card-demo redirect when EXPO_PUBLIC_DEMO=card)
│   ├── welcome.tsx           A-01 landing
│   ├── sign-up.tsx           A-03/05 pick a role
│   ├── onboarding/           details, terms, find-team, request, pending, under-13
│   ├── scan.tsx              A-11
│   ├── signed.tsx            A-10/11 → enters the app
│   ├── dev/card-demo.tsx     the card demo, outside the app's tabs
│   └── (app)/                signed-in area
│       ├── _layout.tsx       the role-based tab bar
│       ├── home/  events/  team/  child/  card/  review/  lists/  me/   one folder per tab
│       └── child/            parent's child tab and the child's profile
├── components/Placeholder.tsx   the placeholder screen used by every route
├── navigation/
│   ├── role.tsx              RoleProvider / useRole (placeholder session)
│   └── tabs.ts               which tabs each role sees + firstTab()
├── demos/CardDemoScreen.tsx
└── types/assets.d.ts         lets TypeScript import .png files
```

## How the role-based tabs work

1. **Sign-up stores a role.** `sign-up.tsx` calls `setRole(role)` from `useRole()`, then goes to
   `/onboarding/details`.
2. **`TABS_BY_ROLE` in `src/navigation/tabs.ts`** is the single table of which tabs each role gets.
3. **`(app)/_layout.tsx` draws the tab bar.**
   - `ALL_TABS` lists every tab in display order. Each one is wrapped in
     `<Tabs.Protected guard={allowed.includes(tab.name)}>`.
   - A tab whose guard is `false` is hidden, and its URL is blocked for that role.
   - If no role is set, the layout redirects to `/welcome`.
   - Import `Tabs` from `expo-router/js-tabs`. The `expo-router` export has been deprecated since SDK 57.
4. **Each tab folder has a `_layout.tsx` returning `<Stack />`**, so screens opened from a tab push
   on top of it with a back button (see [Layouts](#layouts-frames-around-screens)).
5. **Each tab layout sets `unstable_settings = { anchor: 'index' }`**, and `Placeholder` navigates
   with `{ withAnchor: true }`. When a button jumps into another tab, for example Notifications → "A group"
   lands on `/me/communities/1`, that tab's main screen is loaded underneath. Back and re-pressing the
   tab then return to it instead of getting stuck on the detail screen.
6. **One route, different content per role.** Where the wireframe shows a different version of a
   screen for some roles, the screen reads `useRole()` and shows that variant. This keeps one URL
   per place in the app. Examples: `home/index.tsx`, `home/compose.tsx`, `team/index.tsx`,
   `me/index.tsx`, `onboarding/details.tsx`.

## The sitemap (from the wireframe)

### Roles and tab bars

The tab bars come from each board's `tabs` array in the wireframe:

| Role (`Role`) | Sign-up label                     | Tabs                                     | Lands on  |
| ------------- | --------------------------------- | ---------------------------------------- | --------- |
| `athlete`     | Athlete                           | Home · Events · Team · Card · Me         | `/home`   |
| `parent`      | Parent or guardian                | Home · Events · Team · Child · Card · Me | `/home`   |
| `teen`        | (automatic for 13–17)             | Home · Events · Team · Card · Me         | `/home`   |
| `coach`       | (invite only)                     | Home · Events · Team · Card · Me         | `/home`   |
| `member`      | Part of the Team IMPACT community | Home · Events · Card · Me                | `/home`   |
| `recruiter`   | (portal sign-up)                  | Review · Lists · Home · Card · Me ¹      | `/review` |

Open community (docs/open-community.md): every account but staff has an Impact Card, alumni is a
status of athletes (an "Alum" badge, team kept), and sign-up never needs a team: athletes, parents
and teens join one later from the Team tab or Me ("Join a team").

¹ **Recruiter.** The wireframe's recruiter bar is Review · Lists. Review starts by picking a list
(or making one, with its filters), then swipes through that list's deck. Me is added so
recruiters can sign out.

`staff` has no mobile screens; staff use the web portal.

### Signed-out flow

```
/welcome ─ Scan QR ──────────────────────────────────────────────► /scan ─► /signed ─► app
   └─ Create an account ─► /sign-up ─► the role's first tab (no team needed)
                              └─ Under 13? ─► /onboarding/under-13 ─► /sign-up (as a parent) or /welcome

Join a team (optional; Team tab or Me) ─► /onboarding/find-team
   ├─ Request to join ─► /onboarding/request ─► /onboarding/pending
   └─ Scan QR ─► /scan
```

`/signed` → "Enter the app" lands on the role's first tab, using `firstTab()`. Parents also get
"Set up your child's profile".

### Every route and its wireframe board

| Route                   | Screen                                                                | Wireframe                                                                   |
| ----------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `/welcome`              | Welcome                                                               | A-01                                                                        |
| `/sign-up`              | Create account, pick a role                                           | A-03/05                                                                     |
| `/onboarding/under-13`  | Under 13                                                              | A-04                                                                        |
| `/onboarding/details`   | Details, per role                                                     | Details: athlete / parent / teen / coach (A-12) / member (A-47) / recruiter |
| `/onboarding/terms`     | House rules (teen: parent agreed)                                     | A-06                                                                        |
| `/onboarding/find-team` | Find your team                                                        | A-07/08                                                                     |
| `/onboarding/request`   | Request to join (parent / athlete)                                    | A-09 / A1                                                                   |
| `/onboarding/pending`   | Request pending                                                       | A-10                                                                        |
| `/scan`                 | Scan QR                                                               | A-11                                                                        |
| `/signed`               | Signed                                                                | A-10/11                                                                     |
| `/sign-in`              | Email and password sign-in (real API; `?next=` returns after)         |                                                                             |
| `/check-email`          | After sign-up: open the emailed link                                  |                                                                             |
| `/verified`             | The verification link lands here                                      |                                                                             |
| `/forgot-password`      | Ask for a reset link                                                  |                                                                             |
| `/reset-password`       | Set a new password from the emailed link                              |                                                                             |
| `/dev-sign-in`          | Mock API only: sign in as any role or a newcomer                      |                                                                             |
| `/terms-update`         | Agree to changed Terms, Privacy or Acceptable Use (TI-107)            |                                                                             |
| `/invite/[token]`       | Coach invite: create the coach account or sign in                     | HfCoachInvite                                                               |
| `/home`                 | Home feed (parent: no composer)                                       | A-13 / F5                                                                   |
| `/home/notifications`   | Notifications                                                         | P1                                                                          |
| `/home/compose`         | Composer (teen: team only)                                            | A-14 / T3                                                                   |
| `/home/posts/[id]`      | Post, report, block                                                   | A-15/16                                                                     |
| `/home/posts/report`    | Report reason                                                         | P5                                                                          |
| `/events`               | Events                                                                | A-20                                                                        |
| `/events/[id]`          | Event detail                                                          | A-21                                                                        |
| `/events/new`           | Create event                                                          | A3/C7                                                                       |
| `/team`                 | Roster (parent/athlete), roster (teen), or coach requests and members | A-23 / A-23 teen / A-26/27                                                  |
| `/team/qr`              | Coach QR code                                                         | A-28/29                                                                     |
| `/team/remove`          | Remove member                                                         | C3                                                                          |
| `/team/add-coach`       | Add a coach                                                           | C4                                                                          |
| `/team/edit`            | Edit team details                                                     | C5                                                                          |
| `/team/leave`           | A parent takes their family off the team                              |                                                                             |
| `/child`                | Child profile                                                         | A-38                                                                        |
| `/child/profile/[id]`   | The child as their team sees them                                     |                                                                             |
| `/card`                 | Card start / my card                                                  | A-32 / A-32/36                                                              |
| `/card/upload`          | Upload resume                                                         | A-33                                                                        |
| `/card/review`          | Review extracted fields                                               | A-34                                                                        |
| `/card/editor`          | Card editor                                                           | A-35                                                                        |
| `/card/export`          | Export card as image                                                  | A8                                                                          |
| `/card/history`         | Card history by season                                                | A9                                                                          |
| `/review`               | Quick review: pick a list (or make one)                               | A-49                                                                        |
| `/review/deck/[id]`     | A list's deck: swipe right to save, left to pass                      | A-49                                                                        |
| `/review/filters`       | Edit a list's filters (`?listId=`)                                    | R7                                                                          |
| `/review/athletes/[id]` | Recruiter: card and contacts                                          | Recruiter card                                                              |
| `/lists`                | Recruiter lists                                                       | A-50                                                                        |
| `/lists/new`            | New list: name, colour, note, filters                                 | R5                                                                          |
| `/lists/[id]`           | A list: filters, saved athletes, review its deck                      | R6                                                                          |
| `/me`                   | Me (rows depend on role) + sign out                                   | A-39                                                                        |
| `/me/recruiting`        | Contacts and recruiting                                               | A-40/41/42                                                                  |
| `/me/safety`            | Notifications, blocked, delete                                        | A-43/44/45                                                                  |
| `/me/edit`              | Edit your profile (name, photo)                                       | HfMeEdit                                                                    |
| `/me/privacy`           | Who sees you; searchable through official communities                 | HfPrivacy / HfPrivacyTeen                                                   |
| `/me/profile/[id]`      | Someone's profile, shaped for the viewer                              |                                                                             |
| `/me/communities`       | Your communities, find and join (one tap, all open)                   | A-17                                                                        |
| `/me/communities/[id]`  | Community: posts, events, members                                     | A-18                                                                        |
| `/me/communities/new`   | New interest community (General or Care & resources)                  | A6                                                                          |
| `/me/people`            | People directory (replaces Browse alumni)                             | A7                                                                          |
| `/me/people/[id]`       | A person's profile from the directory                                 | L4                                                                          |
| `/dev/card-demo`        | Athlete card demo (not in the wireframe)                              |                                                                             |
| `/dev/tokens`           | Every token and primitive on one page (development)                   |                                                                             |

**Left out:** the wireframe's three "Prototype" boards (Onboarding, CardFlow, RecruiterFlow). They
chain existing screens together rather than adding new ones.

## Common changes

| Task                                                       | What to do                                                                                                                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Build a real screen**                                    | Replace the route file's `<Placeholder …/>` with your component. Keep the file and the `export default`                                                                                 |
| **Add a screen inside a tab**                              | Add a file in that tab's folder, e.g. `(app)/events/rsvp.tsx` → `/events/rsvp`, and link to it with `<Link href>` or `router.push()`                                                    |
| **Add a tab**                                              | Add the name to `TabName` and the relevant roles in `tabs.ts`, add it to `ALL_TABS` in `(app)/_layout.tsx`, then create `(app)/<name>/_layout.tsx` (copy another tab's) and `index.tsx` |
| **Add or change a role's tabs**                            | Edit `TABS_BY_ROLE` in `tabs.ts`. Add new roles to `OPTIONS` in `sign-up.tsx`                                                                                                           |
| **A rule inside a screen** (e.g. teens can't see contacts) | Branch on `useRole()` inside the screen. Tabs only decide which tabs a role sees                                                                                                        |
| **Navigate**                                               | `<Link href="/x">` for links shown on screen; `router.push('/x')` after doing work, e.g. a form submit; `router.replace('/x')` when Back shouldn't return, e.g. after sign-up           |

**Typed routes.** `typedRoutes` is on, so every `href` is checked against the real files, and a
typo or a link to a missing screen is a type error. Expo regenerates the list whenever it runs, so
a red underline on a brand-new route disappears once `npx expo start` is running.

## Joining a team

Two lanes, both for athletes, parents and teens:

- **Slow lane:** `/onboarding/find-team` → `/onboarding/request` → `/onboarding/pending` (polls
  `/me` until the coach approves) → `/signed`. A college with no registered team, or a search that
  matches nothing, offers an email to appdev@teamimpact.org.
- **Fast lane:** `/scan` → `/signed`, no approval. The camera (`src/components/QrScanner.tsx`,
  `expo-camera`) reads the coach's QR; typing the code printed under it is the fallback.
  `codeFromScan` and `qrProblem` in `src/components/join.ts` read the code out of the QR's link and
  turn API errors into a message with a next step (410 expired/turned off, 404 not ours, 409
  already on the team).

**Testing codes** (mock API, `pnpm dev:mock`). Sign in as a newcomer (Leo, Rosa or Eli); the
regular mock users are already on a team.

- A real QR: sign in as the coach on a second screen, Team → QR code. "Turn off" there gives a
  revoked code.
- Typed: `tufts-soccer-live-qr-2026` (or its short code `JUMB-Q7K4`, any case),
  `tufts-soccer-revoked-qr-2026`, `tufts-soccer-expired-qr-2026` (`QR_TOKENS` in
  `apps/api/src/mock/team.ts`). For a QR of the expired code, paste it into any QR generator.
- The mock data lives in memory: restart the API to reset joins and codes.

**Camera.** The permission text is set by the `expo-camera` plugin in `app.json`, and only shows in
a dev or store build (`npx expo run:ios`); Expo Go shows its own. Web needs `localhost` or HTTPS.
The iOS Simulator has no camera. To test a denied camera: iOS Settings → Expo Go (or the dev build)
→ Camera off; Android: App info → Permissions → Camera. Only reinstalling the app brings back the
first-time prompt on iOS.

## Card demo

The athlete card demo lives at `src/demos/CardDemoScreen.tsx`. Its route,
`src/app/dev/card-demo.tsx`, sits outside the tab area, so it never interferes with the
routing. There are three ways to open it:

- **`pnpm demo:card`.** It sets `EXPO_PUBLIC_DEMO=card`, and `src/app/index.tsx` redirects to the
  demo. Restart Expo when switching between this and a normal start; add `-c` if it seems stuck.
- **Deep link:** `teamimpact://dev/card-demo`, or `/dev/card-demo` on web.
- **The "Open card demo" link** on `/`, in development builds only.

## Checking changes

```bash
pnpm --filter @team-impact/athlete typecheck   # also validates every href (typed routes)
pnpm --filter @team-impact/athlete test        # bundles the app for web via expo-router/entry
pnpm format:check
```

This skeleton was checked by crawling a web build for all seven roles: sign up, go through
onboarding, check the tab bar, and press every button on every screen. Every route was reached,
and no button led to a missing page.
