# @team-impact/ui-tokens

Signing Day design tokens (TI-72). One source for Expo native, React Native Web and the Vite portal.
Plain numbers and strings only. Anything that only works on one platform is not a token.

| Group    | Module          | Notes                                                                                                                                                                                                                                                                                |
| -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Colour   | `colors.ts`     | `colors` is the fixed brand palette: logo navy `brand`, logo red `red` (decorative), `action` (`#E3233F`, AA with white), role and Impact Card colours. `themes.dark` / `themes.light` hold every colour that changes with the theme. Edit the constants at the top of the file only |
| Theme    | `theme.ts`      | `ThemePreference` (system / light / dark) and `resolveTheme`: the person's choice wins, `system` follows the device, dark is the default                                                                                                                                             |
| Type     | `typography.ts` | Display: Big Shoulders Display 900 uppercase. Numerals: Jersey 25. UI: Plus Jakarta Sans 500/600/700. `letterSpacing` is in em. Nothing is smaller than 13                                                                                                                           |
| Spacing  | `spacing.ts`    | 2 to 80                                                                                                                                                                                                                                                                              |
| Radius   | `radius.ts`     | Only `tag` 4, `control` 6, `box` 10. Circles are for avatars and dots                                                                                                                                                                                                                |
| Layout   | `layout.ts`     | Control and button heights, min touch target 44, avatar and pill sizes, chrome sizes, glass blur                                                                                                                                                                                     |
| Motion   | `motion.ts`     | Durations (ms), cubic-beziers, spring numbers, staggered rise (`riseDelay`, capped), press scale                                                                                                                                                                                     |
| Icons    | `icons.ts`      | The "Varsity Cut" pack as plain shape data; each app draws it with its one `Icon` primitive                                                                                                                                                                                          |
| Team     | `team.ts`       | Each team's optional colour is set by staff when creating the team (PRD v2.1 S2, TI-148) and stored on the team; default brand navy. `resolveTeamColor` applies the default, `onTeamColor` picks white or ink. Staff can't save a colour where neither reaches 4.5:1                 |
| Contrast | `accessibility` | `textPairs` / `uiPairs` are built for both themes and asserted by the test suite; add new pairings there                                                                                                                                                                             |
| CSS      | `tokens.css`    | Generated: `pnpm --filter @team-impact/ui-tokens build:css`. A test fails if it is stale                                                                                                                                                                                             |

## Accent roles

- Portal: **blue** (`theme.act`) is everything you act on: the one primary button of a view, links,
  selection, focus rings, checked controls. **Red** (`theme.attention`) is attention only: counts,
  critical status, one highlighted title word, the confirm of a destructive action, pale-red field
  errors. No yellow, amber or green. While a side panel is open, its action is the primary.
- Athlete app: filled actions stay the red `action`, with team-colour lighting. `theme.act` is the
  portal's family; don't repurpose `action` for it.

## Themes

Dark is the default; light is a light ground, frosted white glass and navy text with the same blue
and red roles. The Impact Card keeps its dark face in both.

- `tokens.css` puts the dark values on `:root`, the light ones under `:root[data-theme='light']`
  and, when no choice is stored, under `prefers-color-scheme: light`.
- The portal stores the choice in `localStorage` (`ti-theme`) and applies it before first paint
  (`apps/portal/index.html`); the control is in the top bar's settings menu.
- The app reads the same `themes` objects through `useTheme()` / `makeStyles()`
  (`apps/athlete/src/ui/theme.tsx`), follows the device, and stores the choice in a small file
  (localStorage on web); the control is on the Me tab.

## Materials (defined once)

Glass comes in two densities: light glass for chrome, controls and overlays, dark glass for reading
surfaces. Glass, fills, the lit edge, the ground and shadows are recipes in `css.ts` (`--ti-glass-*`,
`--ti-fill-*`, `--ti-lit-edge`, `--ti-ground-image`, `--ti-shadow-*`) and `reading` / `control` /
`chrome` in the app's `theme.tsx`. Blur is used on chrome and overlays only, never on rows or cards;
on native there is no live blur, chrome gets a near-opaque wash. Lit edges follow scroll through one
CSS variable (`--ti-gx`) or one Reanimated shared value, never hover and never a React re-render.

## Per-platform adapters (derived from these values)

- Expo: `apps/athlete/src/ui/motion.ts` (`Easing.bezier`, `withTiming` configs, `withSpring` config), `useReducedMotion`, `theme.tsx`
- Portal: `tokens.css` variables (`--ti-*`) and the classes in `apps/portal/src/ui/ui.css`; animation is CSS only

## Reduced motion

Portal: one `prefers-reduced-motion` block in `ui.css` turns rise, sheen, pulse and press scale off
and makes panels fade. App: `useReducedMotion()`; when true there is no stamp, sheen or press scale,
lit edges stay put, and movement becomes a fade (`FadeSlideIn` and `Sheet` drop their translate).

## Primitives

Implemented per app (RN vs DOM), using only these tokens.

| Primitive | Portal (`apps/portal/src/ui`)                                                                        | App (`apps/athlete/src/ui`)                                                              |
| --------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Text      | `display` / `title` / `body` 14 / `caption` 13 / `eyebrow`                                           | `display` (title at most 40) / `lead` 17 / `body` 16 / `small` 14 / `caption` 13         |
| Button    | `primary` (blue) / `secondary` / `ghost` / `danger` (red confirm); `sm` `md` `lg`                    | `primary` (action red) / `secondary` / `ghost`; 44 / 52 / 56; labels in the display face |
| Input     | `Input`, `Select`: focus ring, pale-red error with `aria-invalid`, disabled                          | `Input`: focus, pale-red error tag, disabled                                             |
| Card      | `reading` (dark glass) / `chrome` (light glass); `lit`, `rise`                                       | `plain` (dark glass) / `dark` (Impact Card base); `lit`                                  |
| Pill      | one style with a dot: `neutral` / `act` / `attention`; `Count`; `InfoPill` for rules and disclaimers | `neutral` / `attention` / `good` / `warn`                                                |
| Avatar    | `Avatar`, `TeamAvatar`, `CardThumb` (Impact Card thumbnail), `Tile`                                  | `Avatar`, `TeamAvatar`                                                                   |
| Overlay   | `Drawer`: side panel; Esc, scrim and close button close it                                           | `Sheet`: bottom sheet; scrim and back button close it                                    |
| Icon      | `Icon` from the shared pack                                                                          | `Icon` from the shared pack                                                              |

## Logo

Official Team IMPACT logo, navy `brand` and `red` exactly. Render it with the `Logo` primitive:
`size` (heights `layout.logo`) and `variant`:

- `light`: the logo as supplied (it has a thin white outline). Light backgrounds, and dark ones at large sizes.
- `dark`: adds a thicker white keyline. Use on dark or busy backgrounds and at small sizes.

Both variants share one canvas (`layout.logoAspectRatio`), so swapping never shifts layout. The
portal uses the SVGs in `apps/portal/public`; the Expo app uses 1x/2x/3x PNGs in `apps/athlete/assets`.
Vector masters and how they were made: `docs/brand/README.md`. Never recolour or redraw the logo.

## Where things live

Tokens are platform-neutral here (plain numbers, strings, hex). Primitives and animation adapters
depend on React Native or the DOM, so they live in each app (`apps/*/src/ui`), as CLAUDE.md and Notion TI-12 both say.

## Lint

`no-restricted-syntax` in the root `eslint.config.mjs` fails hardcoded hex or colour functions, and
non-zero literals for padding/margin/gap, border radius, font size and line height, in `apps/athlete` and
`apps/portal/src`. Runtime data such as team colours belongs in a fixture file with a scoped disable.
