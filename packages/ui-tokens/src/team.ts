import { alpha, colors } from './colors';
import { contrastRatio, contrastThreshold, readableAccent, readableOn } from './accessibility';

/**
 * Each team supplies its own colour at runtime (avatar, card stripe). Falls back to the brand
 * colour when a team has none or the value is not a 6-digit hex.
 */
export function resolveTeamColor(teamColor?: string | null): string {
  return teamColor && /^#[0-9a-fA-F]{6}$/.test(teamColor) ? teamColor : colors.team;
}

/** Text colour (white or ink) that stays legible on a team's colour. */
export const onTeamColor = readableOn;

/**
 * A team colour staff or a coach may pick: white or ink text must reach AA (4.5:1) on it, so names
 * on the avatar and card stripe stay legible. The portal, the athlete app and the API all use this.
 */
export function isReadableTeamColor(hex: string): boolean {
  return (
    Math.max(contrastRatio(colors.white, hex), contrastRatio(colors.ink, hex)) >=
    contrastThreshold.normalText
  );
}

/** A function declaration (hoisted), since accessibility.ts and this file import each other. */
function toWhite(hex: string, share: number) {
  return `#${[1, 3, 5]
    .map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(v + (255 - v) * share)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`.toUpperCase();
}

/**
 * The team's stadium light on a dark ground: the team colour lifted a quarter of the way to white
 * (the glow) and then until it reads 4.5:1 on black, so it shows as a lit edge. On a light ground it
 * is deepened instead, until it reaches 3:1 there. Unknown team: brand navy, never red.
 */
export function teamLight(teamColor: string | null | undefined, ground: string = colors.black) {
  const team = resolveTeamColor(teamColor);
  return contrastRatio(ground, colors.black) < 2
    ? readableAccent(toWhite(team, 0.25), ground, contrastThreshold.normalText)
    : readableAccent(team, ground, contrastThreshold.largeTextOrUi);
}

/** The soft team glow behind the stage, the card and its name panel (mock-up `--glow`). */
export function teamGlow(teamColor: string | null | undefined, opacity = 0.62) {
  return alpha(toWhite(resolveTeamColor(teamColor), 0.25), opacity);
}
