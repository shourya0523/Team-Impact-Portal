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

export type TeamAvatarProps = Omit<AvatarProps, 'color'> & {
  /** Per-team colour supplied at runtime; falls back to brand. */
  teamColor?: string | null;
};

/** Team avatar on the team's colour. Initials flip between white and ink to stay AA-legible. */
export function TeamAvatar({ teamColor, ...props }: TeamAvatarProps) {
  return <Avatar {...props} color={resolveTeamColor(teamColor)} />;
}

/**
 * A tiny Impact Card used as an athlete's avatar in tables: photo window, jersey number on a
 * team-colour foot. Decorative: the name sits beside it.
 */
export function CardThumb({
  photoUrl,
  number,
  teamColor,
}: {
  photoUrl?: string | null;
  number?: string | null;
  teamColor?: string | null;
}) {
  return (
    <span
      aria-hidden="true"
      className="ti-thumb"
      style={{ '--ti-team': resolveTeamColor(teamColor) } as CSSProperties}
    >
      <span className="ti-thumb__photo">
        {photoUrl && <img src={photoUrl} alt="" loading="lazy" />}
      </span>
      <span className="ti-thumb__foot">{number ?? '–'}</span>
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
  size = 'sm',
}: {
  text: string;
  teamColor?: string | null;
  size?: 'sm' | 'md';
}) {
  const bg = resolveTeamColor(teamColor);
  return (
    <span
      aria-hidden="true"
      className={`ti-tile${size === 'md' ? ' ti-tile--md' : ''}`}
      style={{ background: bg, color: onTeamColor(bg) }}
    >
      {text}
    </span>
  );
}
