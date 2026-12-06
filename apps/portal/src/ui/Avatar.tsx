import { onTeamColor, resolveTeamColor } from '@team-impact/ui-tokens';
import type { CSSProperties } from 'react';

export type AvatarProps = {
  /** Used for initials and the accessible name. */
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Runtime background, e.g. a team colour. Initials flip between white and ink to stay AA. */
  color?: string;
};

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

/** A person: a circle with initials on the blue fill, or their photo. */
export function Avatar({ name, src, size = 'md', color }: AvatarProps) {
  const style: CSSProperties | undefined = color
    ? { background: color, color: onTeamColor(color) }
    : undefined;
  return (
    <span role="img" aria-label={name} className={`ti-avatar ti-avatar--${size}`} style={style}>
      {src ? <img src={src} alt="" loading="lazy" /> : initials(name)}
    </span>
  );
}

export type TeamAvatarProps = Omit<AvatarProps, 'color' | 'src'> & {
  /** Per-team colour supplied at runtime; falls back to brand. */
  teamColor?: string | null;
  /** The team's logo (`TeamSummary.logoUrl`). Null or absent: the colour and initials. */
  logoUrl?: string | null;
};

/**
 * Team avatar: the team's logo when it has one, otherwise its colour with initials (which flip
 * between white and ink to stay AA-legible).
 */
export function TeamAvatar({ teamColor, logoUrl, ...props }: TeamAvatarProps) {
  return <Avatar {...props} src={logoUrl ?? undefined} color={resolveTeamColor(teamColor)} />;
}

/**
 * A tiny Impact Card used as an athlete's avatar in tables. With a photo: the photo window over a
 * team-colour foot with the jersey number. Without one: the jersey number (or initials) on the
 * team-colour gradient inside the card's hairline frame, never an empty window. Decorative: the
 * name sits beside it.
 */
export function CardThumb({
  photoUrl,
  number,
  name,
  teamColor,
}: {
  photoUrl?: string | null;
  number?: string | null;
  /** For the initials when there is neither a photo nor a number. */
  name?: string;
  teamColor?: string | null;
}) {
  const mark = number || (name ? initials(name) : '–');
  return (
    <span
      aria-hidden="true"
      className={`ti-thumb${photoUrl ? '' : ' ti-thumb--plain'}`}
      style={{ '--ti-team': resolveTeamColor(teamColor) } as CSSProperties}
    >
      {photoUrl ? (
        <>
          <span className="ti-thumb__photo">
            <img src={photoUrl} alt="" loading="lazy" />
          </span>
          <span className="ti-thumb__foot">{mark}</span>
        </>
      ) : (
        <span className="ti-thumb__frame">{mark}</span>
      )}
    </span>
  );
}

/**
 * Square tile with a team monogram on the team's runtime colour (brand when it has none). Text
 * flips between white and ink to stay AA-legible. Decorative: the name sits beside it.
 */
export function Tile({
  text,
  teamColor,
  logoUrl,
  size = 'sm',
}: {
  text: string;
  teamColor?: string | null;
  /** The team's logo, which replaces the monogram; the colour stays behind it. */
  logoUrl?: string | null;
  size?: 'sm' | 'md';
}) {
  const bg = resolveTeamColor(teamColor);
  return (
    <span
      aria-hidden="true"
      className={`ti-tile${size === 'md' ? ' ti-tile--md' : ''}`}
      style={{ background: bg, color: onTeamColor(bg) }}
    >
      {logoUrl ? <img src={logoUrl} alt="" loading="lazy" /> : text}
    </span>
  );
}
