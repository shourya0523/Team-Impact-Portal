import { Image, StyleSheet, View } from 'react-native';
import { useImageSource } from '@/hooks/useImageSource';
import type { Role } from '@team-impact/contracts';
import { colors, layout, onTeamColor, resolveTeamColor } from '@team-impact/ui-tokens';
import { Text } from './Text';
import { useTheme } from './theme';

type Size = keyof typeof layout.avatar;

export type AvatarProps = {
  /** Used for initials and the accessibility label. */
  name: string;
  uri?: string;
  size?: Size;
  /** Colours the disc by role (colors.role), so a coach reads differently from a parent. */
  role?: Role;
};

const ROLE_BG: Record<Role, string> = {
  staff: colors.role.staff,
  coach: colors.role.coach,
  athlete: colors.role.athlete,
  parent: colors.role.parent,
  teen: colors.role.teen,
  recruiter: colors.role.recruiter,
  // Members (supporters, friends, former Team IMPACT kids) take the old alumni swatch.
  member: colors.role.alumni,
};

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

function Disc({
  name,
  uri,
  size = 'md',
  background,
  color,
}: AvatarProps & { background: string; color: string }) {
  const d = layout.avatar[size];
  // Team logos are this API's files: loaded without the session on the image request.
  const { source, onError } = useImageSource(uri);
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.disc,
        { width: d, height: d, borderRadius: d / 2, backgroundColor: background },
      ]}
    >
      {source ? (
        <Image
          source={source}
          onError={onError}
          style={{ width: d, height: d }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text
          variant={size === 'lg' ? 'body' : size === 'sm' ? 'caption' : 'small'}
          weight="semibold"
          style={{ color }}
        >
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

function NeutralDisc(props: AvatarProps) {
  const theme = useTheme();
  return <Disc {...props} background={theme.pill.bg} color={theme.text.primary} />;
}

/** A person: a circle (the only round shape besides dots) with a photo or initials. */
export function Avatar({ role, ...props }: AvatarProps) {
  if (role) {
    const bg = ROLE_BG[role];
    return <Disc {...props} background={bg} color={onTeamColor(bg)} />;
  }
  return <NeutralDisc {...props} />;
}

export type TeamAvatarProps = Omit<AvatarProps, 'role' | 'uri'> & {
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
  const bg = resolveTeamColor(teamColor);
  return <Disc {...props} uri={logoUrl ?? undefined} background={bg} color={onTeamColor(bg)} />;
}

const styles = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
