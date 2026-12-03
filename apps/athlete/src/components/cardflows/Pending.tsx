import { router, type Href } from 'expo-router';
import { View } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { NavRow } from '@/components/stage';
import { Gutter } from '@/components/ui';
import { GlassPanel, makeStyles, Text, type IconName } from '@/ui';

/**
 * The recruiter and claim screens still wait on their feature tickets: the app has no calls for
 * search, lists, notes or claiming yet. Until then they say so plainly on glass, in the mock-ups'
 * language, and keep the ways on to the next screen as nav rows. Nothing here is made-up data.
 */
export function PendingPanel({ title, children }: { title: string; children: string }) {
  const styles = useStyles();
  return (
    <Gutter>
      <GlassPanel style={styles.panel}>
        <Text variant="title">{title}</Text>
        <Text color="secondary">{children}</Text>
      </GlassPanel>
    </Gutter>
  );
}

export type PendingLink = {
  icon: IconName;
  title: string;
  sub?: string;
  href: Href;
  replace?: boolean;
};

/** Full-width rows to the screens this one leads to (mock-up `nav_row`). */
export function PendingLinks({ links }: { links: PendingLink[] }) {
  return (
    <View>
      {links.map((l) => (
        <NavRow
          key={l.title}
          icon={l.icon}
          title={l.title}
          sub={l.sub}
          // withAnchor: a row that jumps into another tab loads that tab's main screen beneath it.
          onPress={() =>
            l.replace
              ? router.replace(l.href, { withAnchor: true })
              : router.push(l.href, { withAnchor: true })
          }
        />
      ))}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  panel: { padding: spacing.md, gap: spacing.tight },
}));
