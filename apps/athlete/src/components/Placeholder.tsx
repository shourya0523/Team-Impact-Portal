import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { Card, Icon, Text, makeStyles } from '@/ui';
import { Gutter, Screen } from './ui';

export interface PlaceholderLink {
  label: string;
  href: Href;
  /** Swap the current screen instead of stacking on top (for "done" / "enter app" steps). */
  replace?: boolean;
}

/**
 * A screen that is a list of places to go: its title and one row per destination. `wireframe`
 * names the hi-fi board it stands for, for the screens feature tickets still replace.
 */
export function Placeholder({
  title,
  eyebrow,
  wireframe,
  links = [],
  children,
}: {
  title: string;
  eyebrow?: string;
  wireframe?: string;
  links?: PlaceholderLink[];
  children?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <Screen title={title} eyebrow={eyebrow ?? (wireframe ? `Wireframe ${wireframe}` : undefined)}>
      <Gutter gap="sm">
        {links.map((link) => (
          <Card
            key={link.label}
            label={link.label}
            // withAnchor: when a row jumps into another tab, load that tab's main screen beneath it.
            onPress={() =>
              link.replace
                ? router.replace(link.href, { withAnchor: true })
                : router.push(link.href, { withAnchor: true })
            }
          >
            <View style={styles.row}>
              <Text weight="semibold" style={styles.grow}>
                {link.label}
              </Text>
              <Icon name="chevron" size={20} />
            </View>
          </Card>
        ))}
        {children}
      </Gutter>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1 },
}));
