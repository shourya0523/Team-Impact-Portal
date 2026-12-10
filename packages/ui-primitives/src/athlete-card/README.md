# Athlete card (Impact Card)

The Impact Card is a flippable, trading-card-style card for a person's profile. The **front** has
the photo in an inset window, a header (logo, "Impact Card", season, jersey number) and a glass
name panel (first name, surname, position, team, and class / major / division). The **back** is a
solid dark face with experience, skills, an "About" or "Looking for" block, contact details (only
when passed in), a footer line and a ghost jersey number. A lit foil frame in the accent, white and
the team's light runs round the edge. The card keeps its dark face in both themes.

The same card renders in the Expo app (`apps/athlete`) and in the Vite portal (`apps/portal`), from
one data model and one visual spec.

## Using it

```tsx
// Expo app
import { AthleteCard, AthleteCardFace } from '@team-impact/ui-primitives/native';
// Portal
import { AthleteCard, AthleteCardFace } from '@team-impact/ui-primitives/web';

<AthleteCard
  athlete={data} // AthleteCardData, see types.ts
  width={330} // optional, default CARD_WIDTH; height follows CARD_HEIGHT / CARD_WIDTH
  flipped={flipped} // optional: controlled (or pass defaultFlipped and let the card track it)
  onFlippedChange={setFlipped} // optional
  tilt // optional, default false: tilt and shine under the pointer or finger
  gyro // optional, default true: tilt with device movement (only when `tilt` is on)
  dealIn // optional, default true: deal-in on mount
  reduceMotion={reduceMotion} // native only, required: the app's live useReducedMotion() from src/ui
/>;

// One flat, still face for PNG export. Native: pass `ref` and capture it with react-native-view-shot.
<AthleteCardFace athlete={data} side="back" width={width} ref={faceRef} />;
```

The `palette` prop is still accepted on both components and ignored.

Callers in the apps:

- Portal: `pages/recruiter/Athlete.tsx`, through `toCardData()` in `apps/portal/src/athleteCard.ts`.
- App: `app/(app)/card/index.tsx`, `app/(app)/card/export.tsx`, `app/(app)/review/athletes/[id].tsx`,
  `app/(app)/review/deck/[id].tsx` and `components/me/ProfileView.tsx`, through `toCardData()` in
  `apps/athlete/src/components/cardData.ts`.
- Demo: `apps/athlete/src/demos/CardDemoScreen.tsx`, with `sampleAthlete`.

## How a card is drawn

```
AthleteCardData ──prepareCard()──► PreparedCard
                                        │
      native/ or web/ AthleteCard (flip, tilt, deal-in) or AthleteCardFace (flat)
                                        │
      ImpactFaces: Foil ▸ FrontFace / BackFace ▸ Holo (live card only) ▸ Shine (tilt only)
```

`prepareCard()` (`model.ts`) turns the input into display-ready data:

- **List limits:** `CARD_LIMITS` caps stats (3), experience (3), skills (5), facts (2) and
  interests (5). Blank entries are dropped, not drawn as empty rows. The back face also shows only
  two experience rows when there is contact, and fits skills and interests into one row of chips.
- **Team colours:** `teamLight` (foil, surname gradient) and `teamGlow` (panel, halo, no-photo
  background) come from `teamLight` / `teamGlow` in ui-tokens.
- **Front fields:** `teamLabel` ("Tufts Women's Soccer"), `position`, `cells` (class, major,
  division; without them, the first `resume.stats`), `seasonLine`, `jerseyDigits` ("07" stays
  "07") and `surname`, the size that fits the name panel on one line, squeezed past the minimum.
- **Back fields:** `about` is labelled "Looking for" when the bio starts `Looking for:`, else
  "About". `footer` joins the facts, hometown and pronouns, else the season. `contact` lists only
  the channels that have a value.
- **Screen readers:** `describeCard()` builds the label for the visible side.

`PreparedCard` still carries the older rookie-front fields (`nameFit`, `rookieLine`,
`rookieStats`, `teamColor`); `describeCard()` uses `rookieLine` and `rookieStats`.

## File map

```
packages/ui-primitives/
├── assets/team-impact-logo.png   Logo crest, 240px tall so it only ever scales down
└── src/
    ├── index.ts                  Shared exports: types, spec, model, fit, tilt (and legacy art/palette)
    ├── athlete-card/             Shared: no React Native, no DOM
    │   ├── types.ts              AthleteCardData, the card's input
    │   ├── model.ts              prepareCard(), CARD_LIMITS, useFlipState, describeCard, sampleAthlete
    │   ├── spec.ts               Sizes, colours, type and motion; `impact` / `impactText` drive the faces
    │   ├── flip.ts               Flip-angle maths (runs on Reanimated's UI thread)
    │   ├── tilt.ts               Tilt from a point or the device, spring curve for CSS, deal-in pose
    │   ├── fit.ts                fitName(), used by the older rookie name fit
    │   └── palette.ts, patterns.ts, png.ts   Legacy, see below
    ├── native/                   Expo / React Native renderer
    │   ├── index.ts              AthleteCard, AthleteCardFace, teamImpactLogo, plus the shared exports
    │   ├── AthleteCard.tsx       Reanimated + Gesture Handler card, gyro, shine, flat face
    │   ├── ImpactFaces.tsx       Foil, FrontFace, BackFace, Holo
    │   ├── assets.d.ts           Types `*.png` imports as Metro asset ids
    │   └── tsconfig.json         App-side typecheck (also how the editor finds assets.d.ts)
    └── web/                      Portal renderer
        ├── index.ts              AthleteCard, AthleteCardFace, plus the shared exports
        ├── AthleteCard.tsx       DOM + CSS 3D transforms + pointer events, flat face
        ├── ImpactFaces.tsx       Foil, FrontFace, BackFace, Holo
        └── assets.d.ts           Types `*.png` imports as URLs
```

The package has three entry points: `.` (shared), `./native` and `./web`. Each app only bundles
its own renderer. The two `ImpactFaces.tsx` files mirror each other on purpose (React Native and
the DOM treat styles differently); change one, change the other, and check `cardPng.ts` too.

## Size and fonts

Every size in `spec.ts` is in base units on a `CARD_WIDTH × CARD_HEIGHT` (330 × 462, 5:7) card.
Renderers multiply by `width / CARD_WIDTH`, so the card scales to any width.

`impactFonts` in `spec.ts` names three faces: **Plus Jakarta Sans** (500 and 700) for the ui text,
**Big Shoulders** 900 for the display text (the back's name), and **Jersey 25** for numerals (jersey
number, header, initials, ghost number). The package loads no fonts: the app registers them with
expo-font in `apps/athlete/src/ui/fonts.ts`, and the portal loads them from Google Fonts in
`apps/portal/index.html`.

## Motion

- **Flip:** swipe sideways (the card follows and settles on release) or tap / click / Enter /
  Space. The angle is one unbounded number; `settleAngle()` rounds it to the nearest 180° using the
  flick speed, never more than one flip from where the drag started. App: `Gesture.Race(pan, tap)`;
  the pan starts after 10px sideways and fails after 14px vertical, so the page still scrolls.
  Web: pointer events, captured after 8px, with `touch-action: pan-y`; the transform is written to
  the DOM while dragging.
- **Tilt and shine:** off by default, and no app screen turns them on today. With `tilt`, the card
  leans toward the pointer or finger (up to `tilt.maxDegrees` from ui-tokens) with a white hotspot
  and iridescent band (`cardShine`), and springs back on release. With `gyro` it also follows the
  device's movement (native rotation sensor; `deviceorientation` on touch browsers, with iOS asking
  permission on the first tap).
- **Deal-in:** the card drops in from below, turned and small (`cardMotion.deal`), on mount. The
  own-card screen turns it off with `dealIn={false}`.
- **Foil and holo:** the foil frame slides round the edge and a holo band sweeps the whole front
  and the top strip of the back (`impact.foilPeriod`, `impact.holoPeriod`).
- **Reduced motion:** no tilt, gyro, shine or holo sweep, a still foil, instant flips and a fade
  instead of the deal. Native needs the live value passed in as `reduceMotion`; the web reads
  `prefers-reduced-motion` itself.

## PNG export

Exports use the flat face, never the interactive card, so no motion effect ends up in the image.

- **iOS and Android:** `card/export.tsx` renders `AthleteCardFace`, and
  `apps/athlete/src/components/cardShare.ts` captures it with react-native-view-shot and opens the
  share sheet.
- **Web:** `apps/athlete/src/components/cardPng.ts` draws the same faces on a `<canvas>` from
  `prepareCard()` and the `impact` spec, with a still foil and no holo. Keep it in step with
  `ImpactFaces.tsx`.

## Product rules (PRD §2, §6)

The card enforces none of these; it renders whatever it is given. The callers and the API do:

- **Children and teens:** the export face comes from `POST /cards/me/export`, which refuses teens
  (`canExportCard`) and only serves published cards. A teen's card stays with their team.
- **Contact details:** `contact` is drawn only when the caller passes it. Callers pass the API's
  `SharedContact` (only the channels shared with that viewer); exports never carry contact
  (`exportCardData`). Leave it out for teen viewers.
- **Health:** `AthleteCardData` has no field for health or diagnosis data; don't put it in `facts`
  or `bio`. The API's `checkPublish` refuses to publish health details.

## Seeing it

- **App, straight into the demo:** `pnpm demo:card` in `apps/athlete` (or
  `pnpm --filter @team-impact/athlete demo:card`). It sets `EXPO_PUBLIC_DEMO=card`, and
  `apps/athlete/src/app/index.tsx` redirects to the demo.
- **App, normal start:** `pnpm --filter @team-impact/athlete dev`, then open
  `teamimpact://dev/card-demo`, or `/dev/card-demo` on web.
- **Portal:** `pnpm --filter @team-impact/portal dev`, then open an athlete from recruiter search.

## Checking your changes

```bash
pnpm --filter @team-impact/ui-primitives typecheck   # web/shared project, then src/native
pnpm --filter @team-impact/ui-primitives test
pnpm --filter @team-impact/portal test
```

Tests that touch the card:

- `athlete-card/fit.test.ts`: `fitName`.
- `athlete-card/tilt.test.ts`: tilt from a point, spring curve, deal-in, gyro tilt.
- `athlete-card/rookie.test.ts`: `prepareCard()` front fields, blanks, screen reader text, and an
  AA contrast check on the legacy palette.
- `athlete-card/patterns.test.ts`: legacy art, plus `prepareCard()` list limits, experience rows
  and no contact block when contact is omitted.
- `athlete-card/palette.test.ts`: legacy PNG decoder and photo palette.
- `apps/portal/src/App.test.tsx` ("athlete card view"): recruiter contacts and flipping by click.

## Legacy (still exported, not drawn)

The photo palette (`palette.ts`, `png.ts`, `brandPalette`, `paletteFromPixels`), the generated art
(`patterns.ts`, `frontArt` / `backArt`) and the rookie-front spec (`cardLayout`, `cardText`,
`photoBleed`, `cardColors`, `displayFont`, `webFontFamily`) are no longer drawn. `frontArt`,
`backArt`, `brandPalette` and `paletteFromPixels` are still exported from `src/index.ts`, but no
app imports them; only their own tests (`palette.test.ts`, `patterns.test.ts`, `rookie.test.ts`)
do. The live faces still use `svgSafeId` from `patterns.ts`. `CardArt.tsx` (`CardArt`,
`PhotoBleed`) and `samplePhoto.ts` in `native/` and `web/` are not exported and nothing imports
them.

## Open items

- Remove the legacy files, exports and their tests, after moving `svgSafeId` out of `patterns.ts`.
- `CardDemoScreen.tsx` still says the card samples the photo's colours; it doesn't.
