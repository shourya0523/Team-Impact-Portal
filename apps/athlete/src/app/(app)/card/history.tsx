import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { CardVersion } from '@team-impact/contracts';
import { radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { FlowScreen, FlowSection } from '@/components/cardflows/FlowScreen';
import { MiniCard } from '@/components/cardflows/MiniCard';
import { shortDate } from '@/components/format';
import { Async, EmptyState, Gutter } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { GlassPanel, LitBorder, makeStyles, Pill, Text } from '@/ui';

/** Mock-up `mini_card` width in the season history. */
const THUMB = 92;

/** One published version (mock-up `version`): its thumbnail, its number and what it said. */
function Version({ v, current }: { v: CardVersion; current: boolean }) {
  const styles = useStyles();
  const { face } = v;
  const body: ReactNode = (
    <View style={styles.version}>
      <MiniCard
        number={face.jerseyNumber}
        surname={face.lastName}
        photoUrl={face.photoUrl}
        width={THUMB}
      />
      <View style={styles.body}>
        <Text variant="display" size="md">
          Version {v.version}
        </Text>
        {current ? (
          <Pill tone="good" label="Current" />
        ) : (
          <Pill label={`Published ${shortDate(v.publishedAt)}`} />
        )}
        <Text variant="label">
          {[face.position, face.major, `Class of ${face.classYear}`].filter(Boolean).join(' · ')}
        </Text>
        {face.experience.length > 0 && (
          <Text variant="small" color="secondary">
            {face.experience
              .map((e) => [e.role, e.organization].filter(Boolean).join(', '))
              .join(' · ')}
          </Text>
        )}
        {face.skills.length > 0 && (
          <Text variant="small" color="secondary">
            {face.skills.join(' · ')}
          </Text>
        )}
      </View>
    </View>
  );
  // The current card is the lit one; earlier versions sit on plain glass.
  return current ? (
    <LitBorder contentStyle={styles.pad}>{body}</LitBorder>
  ) : (
    <GlassPanel style={[styles.pad, styles.panel]}>{body}</GlassPanel>
  );
}

/** "/card/history": every card the athlete published, grouped by season. Only they see these. */
export default function CardHistory() {
  const styles = useStyles();
  const { state } = useApi(() => api.cardHistory());
  return (
    <FlowScreen back="Card" eyebrow="Impact Card" title="Earlier seasons" accent="seasons">
      <Async state={state}>
        {(versions) =>
          versions.length === 0 ? (
            <Gutter>
              <EmptyState title="No seasons yet">
                Publish your card and each version shows up here.
              </EmptyState>
            </Gutter>
          ) : (
            <Gutter gap="sm">
              {[...new Set(versions.map((v) => v.season))].map((season, n) => (
                <View key={season} style={styles.season}>
                  <FlowSection first={n === 0}>{`Season ${season}`}</FlowSection>
                  {versions
                    .filter((v) => v.season === season)
                    .map((v, i) => (
                      <Version
                        key={`${v.season}-${v.version}`}
                        v={v}
                        current={i === 0 && season === versions[0]?.season}
                      />
                    ))}
                </View>
              ))}
            </Gutter>
          )
        }
      </Async>
    </FlowScreen>
  );
}

const useStyles = makeStyles(() => ({
  season: { gap: spacing.snug - spacing['2xs'] },
  version: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.snug + spacing['2xs'] },
  body: { flex: 1, minWidth: 0, gap: spacing.tight, alignItems: 'flex-start' },
  pad: { padding: spacing.snug + spacing['2xs'] },
  panel: { borderRadius: radius.box },
}));
