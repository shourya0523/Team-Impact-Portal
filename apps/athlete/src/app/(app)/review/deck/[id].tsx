import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import type { DeckItem } from '@team-impact/contracts';
import { AthleteCardFace, type CardSide } from '@team-impact/ui-primitives/native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { CardStage } from '@/components/card-stage';
import { toCardData } from '@/components/cardData';
import { filtersSummary, ListDot, useIdentityFilter } from '@/components/lists/kit';
import { SwipeCard, type Decision } from '@/components/lists/SwipeCard';
import { Async, EmptyState, ErrorText, FooterRow, Gutter, Info, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, haptics, makeStyles, Text, useReducedMotion } from '@/ui';

/** The card's width in the deck; narrower phones get a narrower card. */
const DECK_WIDTH = 300;

type Queue = { items: DeckItem[]; status: 'loading' | 'ready' | 'error'; error?: Error };

/**
 * The deck: the list's next cards, one at a time. Decided cards drop out of the API's deck, so a
 * fresh first page always continues where the recruiter left off; ids decided on this phone are
 * kept out too, in case the API hasn't caught up.
 */
const useDeck = (listId: string) => {
  const [queue, setQueue] = useState<Queue>({ items: [], status: 'loading' });
  const decided = useRef(new Set<string>());
  const loading = useRef(false);

  const fill = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    api
      .deck(listId)
      .then(
        (page) =>
          setQueue((q) => {
            const have = new Set(q.items.map((i) => i.card.athleteId));
            const fresh = page.items.filter(
              (i) => !decided.current.has(i.card.athleteId) && !have.has(i.card.athleteId),
            );
            return { items: [...q.items, ...fresh], status: 'ready' };
          }),
        (error: Error) => setQueue((q) => ({ ...q, status: 'error', error })),
      )
      .finally(() => {
        loading.current = false;
      });
  }, [listId]);

  useEffect(fill, [fill]);

  /** Takes the top card off (it's been decided). Asks for more when only one is left. */
  const pop = useCallback(() => {
    setQueue((q) => {
      const [head, ...rest] = q.items;
      if (head) decided.current.add(head.card.athleteId);
      return { ...q, items: rest };
    });
  }, []);

  /** A decision the API refused: the card comes back on top, and may be decided again. */
  const putBack = useCallback((item: DeckItem) => {
    decided.current.delete(item.card.athleteId);
    setQueue((q) => ({ ...q, items: [item, ...q.items] }));
  }, []);

  useEffect(() => {
    if (queue.status === 'ready' && queue.items.length <= 1) fill();
  }, [queue.status, queue.items.length, fill]);

  return { queue, pop, putBack, retry: fill };
};

/**
 * "/review/deck/[id]": Quick review for one list (open community §6). Only cards matching the
 * list's filters, not already on it and not passed for it. Swipe right or Save to save the athlete
 * to the list; swipe left or Pass to pass them for this list only. Under reduced motion the card
 * fades instead of flying off.
 */
export default function Deck() {
  const styles = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const list = useApi(() => api.list(id), [id]);
  const identity = useIdentityFilter();
  const { queue, pop, putBack, retry } = useDeck(id);
  const [exiting, setExiting] = useState<Decision | null>(null);
  const [side, setSide] = useState<CardSide>('front');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const cardWidth = Math.min(width - spacing.md * 2, DECK_WIDTH);
  const top = queue.items[0];

  const decide = (decision: Decision) => {
    if (!top || exiting) return;
    setError(null);
    setExiting(decision);
    if (decision === 'save') haptics.success();
    else haptics.select();
    // Optimistic: the card leaves at once; a refusal brings it back with the reason.
    api.decideDeck(id, top.card.athleteId, decision).then(
      () => decision === 'save' && setSaved((n) => n + 1),
      (e: Error) => {
        putBack(top);
        setError(describeError(e));
      },
    );
  };

  const onExited = useCallback(() => {
    pop();
    setSide('front');
    setExiting(null);
  }, [pop]);

  const name = list.state.status === 'ready' ? list.state.data.name : 'Quick review';

  return (
    <Screen
      back="Review"
      eyebrow="Quick review"
      title={name}
      accent={name.split(' ').pop()}
      footer={
        top && (
          <FooterRow>
            <Button
              label="Pass"
              icon="close"
              variant="secondary"
              stretch
              disabled={!!exiting}
              accessibilityLabel={`Pass ${top.card.firstName} ${top.card.lastName} for this list`}
              onPress={() => decide('pass')}
            />
            <Button
              label="Save"
              icon="check"
              stretch
              disabled={!!exiting}
              accessibilityLabel={`Save ${top.card.firstName} ${top.card.lastName} to this list`}
              onPress={() => decide('save')}
            />
          </FooterRow>
        )
      }
    >
      <Async state={list.state} onRetry={list.reload}>
        {(l) => (
          <Gutter gap="sm">
            <View style={styles.listHead}>
              <ListDot color={l.color} />
              <Text variant="small" color="secondary" style={styles.grow}>
                {filtersSummary(l.filters, identity.communities)}
              </Text>
              <Button
                label="Edit filters"
                variant="secondary"
                size="sm"
                icon="filter"
                onPress={() =>
                  router.push({ pathname: '/review/filters', params: { listId: l.id } })
                }
              />
            </View>
            <Text variant="small" color="muted">
              {`${l.athleteCount + saved} saved to this list`}
            </Text>
          </Gutter>
        )}
      </Async>

      {queue.status === 'error' && queue.items.length === 0 ? (
        <Gutter>
          <EmptyState title="Couldn’t load cards" action={{ label: 'Try again', onPress: retry }}>
            {queue.error ? describeError(queue.error) : undefined}
          </EmptyState>
        </Gutter>
      ) : queue.status === 'loading' ? (
        <Async state={{ status: 'loading' }}>{() => null}</Async>
      ) : !top ? (
        <Gutter>
          <EmptyState
            title="You’re through this list"
            action={{
              label: 'Edit filters',
              onPress: () => router.push({ pathname: '/review/filters', params: { listId: id } }),
            }}
          >
            No more open cards match its filters. New athletes who match show up here.
          </EmptyState>
        </Gutter>
      ) : (
        <>
          <CardStage tight>
            <SwipeCard
              key={top.card.athleteId}
              width={cardWidth}
              reduceMotion={reduceMotion}
              exiting={exiting}
              onSwipe={decide}
              onExited={onExited}
            >
              <AthleteCardFace
                athlete={toCardData(top.card, top.card.contact)}
                side={side}
                width={cardWidth}
              />
            </SwipeCard>
          </CardStage>
          <Gutter gap="sm">
            <View style={styles.actions}>
              <Button
                label={side === 'front' ? 'See the back' : 'See the front'}
                icon="flip"
                variant="secondary"
                size="sm"
                stretch
                onPress={() => setSide((s) => (s === 'front' ? 'back' : 'front'))}
              />
              <Button
                label="Open card"
                icon="card"
                variant="secondary"
                size="sm"
                stretch
                onPress={() =>
                  router.push({
                    pathname: '/review/athletes/[id]',
                    params: { id: top.card.athleteId },
                  })
                }
              />
            </View>
            {top.latestNote && (
              <Text variant="small" color="secondary">
                {`Note from ${top.latestNote.author.firstName}: ${top.latestNote.text}`}
              </Text>
            )}
            {error && <ErrorText>{error}</ErrorText>}
            <Info label="How this works">
              Swipe right or tap Save to add them to this list. Swipe left or tap Pass and they
              won’t come up in this list again; other lists still show them. Athletes are never
              told.
            </Info>
          </Gutter>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  listHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
}));
