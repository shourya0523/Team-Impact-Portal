import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { AthleteCard } from '@team-impact/ui-primitives/native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { CardStage } from '@/components/card-stage';
import { toCardData } from '@/components/cardData';
import { ContactRows, hasContact } from '@/components/contact';
import { ListDot } from '@/components/lists/kit';
import { HintPill } from '@/components/stage';
import { Async, Chip, ErrorText, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { haptics, makeStyles, Text, useReducedMotion } from '@/ui';

const HERO_WIDTH = 290;

/** Your company's lists as chips: tapping one saves the athlete to it. */
function SaveToList({ athleteId }: { athleteId: string }) {
  const styles = useStyles();
  const lists = useApi(() => api.lists());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = (listId: string) => {
    setBusy(listId);
    setError(null);
    api
      .addToList(listId, athleteId)
      .then(
        () => {
          haptics.success();
          setSaved((s) => new Set(s).add(listId));
        },
        (e: Error) => setError(describeError(e)),
      )
      .finally(() => setBusy(null));
  };
  return (
    <Async state={lists.state} onRetry={lists.reload}>
      {(all) =>
        all.length === 0 ? (
          <Text variant="small" color="muted">
            Make a list first, from the Lists tab.
          </Text>
        ) : (
          <View style={styles.chips}>
            {all.map((l) => (
              <View key={l.id} style={styles.chip}>
                <ListDot color={l.color} />
                <Chip
                  label={
                    saved.has(l.id) ? `Saved to ${l.name}` : busy === l.id ? 'Saving…' : l.name
                  }
                  icon={saved.has(l.id) ? 'check' : undefined}
                  selected={saved.has(l.id)}
                  disabled={saved.has(l.id) || busy !== null}
                  accessibilityLabel={`Save to ${l.name}`}
                  onPress={() => save(l.id)}
                />
              </View>
            ))}
            {error && <ErrorText>{error}</ErrorText>}
          </View>
        )
      }
    </Async>
  );
}

/**
 * "/review/athletes/[id]" (mock-up ReviewAthlete): one athlete's card as a recruiter sees it (only
 * published, open-to-recruiting cards of athletes reach here), the contacts they share with
 * recruiters, and saving them to one of your company's lists.
 */
export default function RecruiterCard() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { state, reload } = useApi(() => api.recruiterCard(id), [id]);
  const title =
    state.status === 'ready' ? `${state.data.firstName} ${state.data.lastName}` : 'Card';
  return (
    <Screen back="Back" eyebrow="Athlete card" title={title} accent={title.split(' ').pop()}>
      <Async state={state} onRetry={reload}>
        {(card) => (
          <>
            <View>
              <CardStage>
                <AthleteCard
                  athlete={toCardData(card, card.contact)}
                  width={Math.min(width - spacing.md * 2, HERO_WIDTH)}
                  reduceMotion={reduceMotion}
                />
              </CardStage>
              <HintPill>Tap or swipe the card to see the back.</HintPill>
            </View>
            <View style={styles.group}>
              <SectionLabel>Contact</SectionLabel>
              {hasContact(card.contact) ? (
                <ContactRows contact={card.contact} ownerId={card.athleteId} />
              ) : (
                <Gutter>
                  <Text variant="small" color="muted">
                    Hasn’t shared contact details with recruiters.
                  </Text>
                </Gutter>
              )}
            </View>
            <View style={styles.group}>
              <SectionLabel>Save to a list</SectionLabel>
              <Gutter>
                <SaveToList athleteId={card.athleteId} />
              </Gutter>
            </View>
          </>
        )}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
}));
