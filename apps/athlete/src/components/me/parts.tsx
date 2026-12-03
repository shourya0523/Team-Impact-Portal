import type { ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, layout, radius, spacing, typography } from '@team-impact/ui-tokens';
import { BackBar } from '@/components/stage';
import {
  chrome,
  Icon,
  LitEdge,
  makeStyles,
  Text,
  typeStyle,
  useStage,
  useTheme,
  type IconName,
} from '@/ui';

/**
 * Me, profile and privacy composites (mock-ups HfMe … HfAlumniProfile). Built only from the
 * foundation primitives and tokens; nothing here is shared outside the Me group.
 */

/** The lit line under the top bar and under the Me photo (mock-up `LIT`, 3px there). */
const LIT_LINE = 3;

/**
 * The pinned top bar of every Me screen (mock-up `topbar`): glass chrome, a back chevron with the
 * place it returns to ("Me", "Back", "Alumni"), an optional action on the right (the report flag),
 * and the lit line along the bottom. Pass it to `Screen` as `bar=`.
 */
export function TopBar({ title, right }: { title: string; right?: ReactNode }) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      <BackBar title={title} right={right} />
      <LitEdge height={LIT_LINE} />
    </View>
  );
}

/** The page title under a pinned top bar: the red eyebrow over the display title. */
export function PageTitle({
  eyebrow,
  title,
  accent,
}: {
  eyebrow?: string;
  title: string;
  /** Words drawn in the accent; `true` lights the whole title ("PRIVACY"). */
  accent?: string | true;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View style={styles.title}>
      {eyebrow && (
        <Text variant="eyebrow" style={{ color: stage.accent }}>
          {eyebrow}
        </Text>
      )}
      <AccentWords text={title} accent={accent} size="xl" />
    </View>
  );
}

/** A section heading in the display face (mock-up `h2`): "Searchable by RECRUITERS". */
export function SectionTitle({ title, accent }: { title: string; accent?: string | true }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionTitle}>
      <AccentWords text={title} accent={accent} size="sm" />
    </View>
  );
}

/**
 * Display words with an accent: `accent` is a word or words at the end of `text` (case-insensitive)
 * or `true` for all of it. `onPhoto` keeps white lettering and the card's pale accent over a photo.
 */
export function AccentWords({
  text,
  accent,
  size,
  onPhoto,
}: {
  text: string;
  accent?: string | true;
  size: 'xl' | 'sm' | 'xxl';
  onPhoto?: boolean;
}) {
  const stage = useStage();
  const lit = onPhoto ? colors.card.accent : stage.accent;
  const split =
    accent === true
      ? 0
      : accent && text.toLowerCase().endsWith(accent.toLowerCase())
        ? text.length - accent.length
        : text.length;
  const head = text.slice(0, split);
  const tail = text.slice(split);
  return (
    <Text variant="display" size={size} color={onPhoto ? 'onFill' : 'ink'}>
      {head}
      {tail ? (
        <Text variant="display" size={size} accessibilityRole="none" style={{ color: lit }}>
          {tail}
        </Text>
      ) : null}
    </Text>
  );
}

/** Crests this big or larger (the edit and child crests) carry the largest jersey numerals. */
const BIG_CREST = 110;
/** Initials sizes: a 44 crest uses the avatar size, a 64+ one the jersey numerals, a big one more. */
const crestText = (size: number) =>
  size >= BIG_CREST
    ? typography.numeral.lg
    : size >= layout.avatar.lg
      ? typography.numeral.md
      : typography.numeral.sm;

/**
 * A round crest (mock-up `crest`): initials in the jersey face, or the photo, inside a 2px ring.
 * `lit` rings it in the accent (the person a page is about, their team).
 */
export function Crest({
  label,
  size,
  uri,
  lit,
}: {
  /** Initials ("SO", "TW", "M"). */
  label: string;
  size: number;
  uri?: string | null;
  lit?: boolean;
}) {
  const styles = useStyles();
  const stage = useStage();
  return (
    <View
      aria-hidden
      style={[
        styles.crest,
        { width: size, height: size, borderRadius: size / 2 },
        lit && { borderColor: stage.accent },
      ]}
    >
      {uri ? (
        <Image
          source={{ uri, width: size, height: size }}
          style={{
            width: size - CREST_RING * 2,
            height: size - CREST_RING * 2,
            borderRadius: size,
          }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text variant="numeral" style={typeStyle(crestText(size))}>
          {label}
        </Text>
      )}
    </View>
  );
}
const CREST_RING = 2;

/** "Tufts Women's Soccer": the school's short name before the team's, as the card says it. */
export const teamLabel = (team: { name: string; college: { name: string } }) => {
  const school = team.college.name.replace(/\s+University$/i, '').trim();
  return team.name.toLowerCase().includes(school.toLowerCase())
    ? team.name
    : `${school} ${team.name}`;
};

export const initials = (...names: string[]) =>
  names
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * A full-width row that opens something (mock-up `rowlink` / `nav_row`): an icon or a crest on the
 * left, a title and a line under it, a chevron. `quiet` greys the title and drops the chevron
 * (Sign out). `top` draws the hairline above it.
 */
export function LinkRow({
  icon,
  left,
  title,
  sub,
  onPress,
  quiet,
  top = true,
  chevron = true,
  accessibilityRole = 'button',
}: {
  icon?: IconName;
  left?: ReactNode;
  title: string;
  sub?: string;
  onPress?: () => void;
  quiet?: boolean;
  top?: boolean;
  chevron?: boolean;
  accessibilityRole?: 'button' | 'link';
}) {
  const styles = useStyles();
  const theme = useTheme();
  const body = (
    <>
      {icon && <Icon name={icon} size={24} color={quiet ? theme.text.muted : undefined} />}
      {left}
      <View style={styles.grow}>
        <Text variant="lead" weight="semibold" color={quiet ? 'muted' : 'ink'}>
          {title}
        </Text>
        {sub && (
          <Text variant="small" color="muted">
            {sub}
          </Text>
        )}
      </View>
      {onPress && chevron && !quiet && <Icon name="chevron" size={20} color={theme.text.muted} />}
    </>
  );
  const style = [styles.row, top && styles.rowTop];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={sub ? `${title}. ${sub}` : title}
      style={({ pressed }) => [...style, pressed && { backgroundColor: theme.tint.pressed }]}
    >
      {body}
    </Pressable>
  );
}

/** A short visible status line (mock-up `note` with a tone): "Saved. Your team sees …". */
export function StatusNote({
  icon = 'check',
  tone = 'good',
  children,
}: {
  icon?: IconName;
  tone?: 'good' | 'warn';
  children: string;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const dot = theme.stage[tone];
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[styles.status, { borderLeftColor: dot }]}
    >
      <Icon name={icon} size={18} color={dot} strokeWidth={2.4} />
      <Text variant="small" weight="semibold" style={styles.grow}>
        {children}
      </Text>
    </View>
  );
}

/**
 * The destructive confirm (mock-up `btn(..., 'danger')`): a pale red tag with red display
 * lettering. The foundation Button has no danger variant, so it lives here.
 */
export function DangerButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.danger,
        pressed && { opacity: 0.8 },
        disabled && { opacity: theme.disabledOpacity },
      ]}
    >
      <Text
        numberOfLines={1}
        style={[typeStyle(typography.buttonSm), { color: theme.attention.text }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1, gap: spacing['2xs'] },
  bar: {
    zIndex: 2,
    boxShadow: [{ offsetX: 0, offsetY: spacing.xs, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  title: {
    gap: spacing['2xs'],
    paddingHorizontal: spacing.md,
    paddingTop: spacing.tight,
  },
  sectionTitle: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  crest: {
    flexShrink: 0,
    borderWidth: CREST_RING,
    borderColor: t.stage.avatarRing,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug + spacing['2xs'],
    minHeight: layout.minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug + spacing['2xs'],
  },
  rowTop: { borderTopWidth: 1, borderTopColor: t.hairline },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingVertical: spacing.snug,
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.box,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    borderLeftWidth: LIT_LINE,
    backgroundColor: t.stage.panel,
  },
  danger: {
    flex: 1,
    minHeight: layout.buttonHeight.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.attention.tintBorder,
    backgroundColor: t.attention.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
