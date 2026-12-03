import { router } from 'expo-router';
import { useContext, useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layout, spacing } from '@team-impact/ui-tokens';
import { BackBar, TitleBlock } from '@/components/stage';
import { BottomChrome, Screen } from '@/components/ui';
import { chrome, Icon, LitEdge, makeStyles, Text, useLightTeam, useTheme } from '@/ui';

/**
 * The card and recruiter flow screens as the mock-ups draw them: a pinned glass top bar (back with
 * the parent's name, or a close cross) with a lit line, the red eyebrow over the display title,
 * the content, and a pinned glass footer for the screen's actions (mock-up `topbar` + `footer`).
 */

/** The pinned top bar: "‹ Card" or a close cross, on glass, with the lit line under it. */
export function FlowBar({
  back,
  close,
  right,
}: {
  /** The screen it goes back to ("Card", "Upload", "Me"). */
  back?: string;
  /** A cross instead of a back chevron: for sheets of settings such as filters. */
  close?: boolean;
  right?: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[chrome(theme, 'bar'), { paddingTop: insets.top }]}>
      {close ? (
        <View style={styles.closeRow}>
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Icon name="x" size={26} />
          </Pressable>
          <View style={styles.grow} />
          {right}
        </View>
      ) : (
        <BackBar title={back} right={right} />
      )}
      <LitEdge />
    </View>
  );
}

/**
 * The pinned action footer (mock-up `footer`): glass, a hairline and a shadow above it, and the
 * content scrolls clear of it. The mock-ups draw it where there is no tab bar; inside a tab the
 * tab bar's scrim would fade it, so there the same actions close the scrolling content instead.
 */
function FlowFooter({
  children,
  bottom,
  onLayout,
}: {
  children: ReactNode;
  bottom: number;
  onLayout: (e: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      onLayout={onLayout}
      style={[
        styles.footer,
        chrome(theme, 'bar'),
        { bottom, paddingBottom: insets.bottom + spacing.snug },
      ]}
    >
      {children}
    </View>
  );
}

/** Two footer buttons side by side. */
export function FooterRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.footerRow}>{children}</View>;
}

export function FlowScreen({
  back,
  close,
  barRight,
  eyebrow,
  title,
  accent,
  titleRight,
  footer,
  teamColor,
  children,
}: {
  back?: string;
  close?: boolean;
  barRight?: ReactNode;
  eyebrow?: string;
  title: string;
  accent?: string;
  /** Beside the title (the mock-ups' "Filters · 2", "+ New list"). */
  titleRight?: ReactNode;
  footer?: ReactNode;
  /** The team colour, when the screen knows it, for the stage light. */
  teamColor?: string | null;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const below = useContext(BottomChrome);
  const [footerHeight, setFooterHeight] = useState(0);
  useLightTeam(teamColor);
  const bar = back || close ? <FlowBar back={back} close={close} right={barRight} /> : null;
  const pinned = below === 0;
  const actions = footer && !pinned ? <View style={styles.inline}>{footer}</View> : null;
  const body = (
    <>
      <TitleBlock eyebrow={eyebrow} title={title} accent={accent} right={titleRight} />
      {children}
      {actions}
    </>
  );
  return (
    <View style={styles.fill}>
      <BottomChrome.Provider value={below + (footer && pinned ? footerHeight : 0)}>
        {bar ? (
          <Screen title={title} bar={bar}>
            {body}
          </Screen>
        ) : (
          <Screen title={title} eyebrow={eyebrow} accent={accent} right={titleRight}>
            {children}
            {actions}
          </Screen>
        )}
      </BottomChrome.Provider>
      {footer && pinned && (
        <FlowFooter
          bottom={below}
          onLayout={(e) => setFooterHeight(Math.round(e.nativeEvent.layout.height))}
        >
          {footer}
        </FlowFooter>
      )}
    </View>
  );
}

/** A section heading inside the gutter (SectionLabel carries its own gutter, so it can't nest). */
export function FlowSection({ children, first }: { children: string; first?: boolean }) {
  const styles = useStyles();
  return (
    <Text variant="eyebrow" color="secondary" style={[styles.section, first && styles.first]}>
      {children}
    </Text>
  );
}

const useStyles = makeStyles((t) => ({
  fill: { flex: 1 },
  grow: { flex: 1 },
  pressed: { opacity: 0.8 },
  closeRow: {
    height: layout.app.topBar,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
  },
  close: {
    width: layout.minTouchTarget,
    height: layout.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    gap: spacing.snug - spacing['2xs'],
    paddingTop: spacing.snug,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: t.stage.panelEdge,
    boxShadow: [{ offsetX: 0, offsetY: -spacing.sm, blurRadius: spacing.lg, color: t.shadow.bar }],
  },
  inline: {
    gap: spacing.snug - spacing['2xs'],
    paddingHorizontal: spacing.md,
    paddingTop: spacing.snug,
    marginTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: t.hairline,
  },
  footerRow: { flexDirection: 'row', gap: spacing.snug - spacing['2xs'] },
  section: { marginTop: spacing.md + spacing.xs, marginBottom: spacing.none - spacing.xs },
  first: { marginTop: spacing.none },
}));
