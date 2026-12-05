import { router } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { AthleteCard, cardHeightFor } from '@team-impact/ui-primitives/native';
import { alpha, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { toCardData } from '@/components/cardData';
import { ActionTile, HintPill, NavRow } from '@/components/stage';
import { Async, ErrorText, Gutter, Screen, SectionLabel, Info } from '@/components/ui';
import { shortDate } from '@/components/format';
import { useApi } from '@/hooks/useApi';
import {
  Pill,
  Button,
  Card,
  GlassPanel,
  gradient,
  haptics,
  Icon,
  LitEdge,
  Text,
  useCardReveal,
  useReducedMotion,
  makeStyles,
  useStage,
  useTheme,
  useLightTeam,
} from '@/ui';

/** The card's size in the mock-up; narrower phones get a narrower card. */
const CARD_WIDTH = 330;
/** The stage light behind the card (mock-up `card_stage`): this wide and tall, nudged up. */
const GLOW = { width: 460, height: 560, lift: 30 };
/** The aura reaches this far past the card on every side, so its light spills over the edges. */
const AURA_SPILL = 1.3;

/**
 * "/card": the athlete's Impact Card. Start screen (upload or build by hand) before the first
 * publish; afterwards the card itself, its status and what to do next.
 */
export default function CardHome() {
  const styles = useStyles();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const { state, reload } = useApi(() => api.myCard());
  const [error, setError] = useState<string | null>(null);
  // The card names its team, colour included: light the app with it.
  useLightTeam(state.status === 'ready' ? state.data.card?.team?.color : undefined);
  const cardWidth = Math.min(width - spacing.md * 2, CARD_WIDTH);
  const stage = useStage();
  const reveal = useCardReveal(state.status === 'ready' && !!state.data.card);

  const done = {
    ok: () => {
      haptics.success();
      setError(null);
      reload();
    },
    fail: (e: Error) => {
      haptics.error();
      setError(e.message);
    },
  };
  const publish = () => api.publishCard().then(done.ok, done.fail);
  const unpublish = () => api.unpublishCard().then(done.ok, done.fail);

  return (
    <Screen eyebrow="Impact Card" title="My card" accent="card">
      <Async state={state}>
        {({ card, draft, pendingResume }) => (
          <>
            <Gutter>
              {pendingResume && (
                <Card
                  onPress={() => router.push('/card/review')}
                  label="Review what we read from your resume"
                  style={[styles.row, styles.tint]}
                >
                  <Icon name="check" size={20} color={theme.text.primary} />
                  <View style={styles.grow}>
                    <Text weight="semibold" color="ink">
                      Review your resume
                    </Text>
                    <Text variant="small" color="ink">
                      Nothing from it shows on your card until you check and confirm it.
                    </Text>
                  </View>
                </Card>
              )}

              {card ? (
                <>
                  <View style={styles.status}>
                    <View style={styles.badges}>
                      <Pill
                        tone={card.visibility.published ? 'good' : 'attention'}
                        label={card.visibility.published ? 'Published' : 'Not published'}
                      />
                      {card.visibility.openToRecruiting && (
                        <Pill tone="attention" label="Open to recruiting" />
                      )}
                    </View>
                    <Text variant="small" color="muted">
                      Season {card.season} · updated {shortDate(card.updatedAt)}
                    </Text>
                  </View>
                  <View style={styles.stage}>
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.glow,
                        gradient(
                          `radial-gradient(closest-side, ${stage.glow} 0%, ${alpha(stage.glow, 0)} 100%)`,
                        ),
                        reveal.glow,
                      ]}
                    />
                    <View style={styles.stageEdge}>
                      <LitEdge />
                    </View>
                    <Animated.View style={reveal.card}>
                      {/*
                        The aura: light spilling past the card's edges. A radial gradient with no
                        edges of its own, so nothing hard-edged shows when the card turns side-on.
                      */}
                      <Animated.View
                        pointerEvents="none"
                        style={[
                          styles.aura,
                          {
                            width: cardWidth * AURA_SPILL,
                            height: cardHeightFor(cardWidth) * AURA_SPILL,
                            left: (cardWidth * (1 - AURA_SPILL)) / 2,
                            top: (cardHeightFor(cardWidth) * (1 - AURA_SPILL)) / 2,
                          },
                          gradient(
                            `radial-gradient(closest-side, ${stage.glow} 55%, ${alpha(stage.glow, 0)} 100%)`,
                          ),
                          reveal.aura,
                        ]}
                      />
                      {/* The reveal replaces the card's own deal-in, so the two never fight. */}
                      <AthleteCard
                        athlete={toCardData(card, card.contact)}
                        width={cardWidth}
                        reduceMotion={reduceMotion}
                        dealIn={false}
                      />
                    </Animated.View>
                  </View>
                  <HintPill>Tap or swipe the card to see the back.</HintPill>
                  <View style={styles.tiles}>
                    <ActionTile
                      icon="edit"
                      label="Edit"
                      onPress={() => router.push('/card/editor')}
                    />
                    <ActionTile
                      icon="download"
                      label="Export"
                      onPress={() => router.push('/card/export')}
                    />
                    <ActionTile
                      icon="history"
                      label="Seasons"
                      onPress={() => router.push('/card/history')}
                    />
                    <ActionTile
                      icon="briefcase"
                      label="Recruiting"
                      onPress={() => router.push('/me/recruiting')}
                    />
                  </View>
                </>
              ) : (
                <GlassPanel style={styles.panel}>
                  <Text variant="display" size="sm" color="ink">
                    Build your card
                  </Text>
                  <Text color="secondary">
                    Your Impact Card is your resume here. Upload one and we’ll fill in what we can,
                    or type it in yourself. You check everything before anyone sees it.
                  </Text>
                  <Button
                    label="Upload resume"
                    icon="plus"
                    onPress={() => router.push('/card/upload')}
                  />
                  <Button
                    label="Fill it in myself"
                    variant="secondary"
                    onPress={() => router.push('/card/editor')}
                  />
                </GlassPanel>
              )}

              {draft && (
                <GlassPanel style={styles.panel}>
                  <Text variant="lead" weight="semibold">
                    You have unpublished changes
                  </Text>
                  <Info label="Who sees drafts">
                    Only you see them. Publishing updates the card your team
                    {card?.visibility.openToRecruiting ? ' and recruiters' : ''} see.
                  </Info>
                  <View style={styles.actions}>
                    <Button
                      label="Keep editing"
                      variant="secondary"
                      size="sm"
                      stretch
                      onPress={() => router.push('/card/editor')}
                    />
                    <Button label="Publish" size="sm" stretch onPress={publish} />
                  </View>
                </GlassPanel>
              )}
              {card && !draft && (
                <GlassPanel style={styles.panel}>
                  <Text variant="lead" weight="semibold">
                    {!card.visibility.published
                      ? 'Only you see this card'
                      : card.visibility.openToRecruiting
                        ? 'Visible to your team and partner recruiters'
                        : 'Visible to your team'}
                  </Text>
                  <Info label="Publishing and unpublishing">
                    {card.visibility.published
                      ? 'Unpublishing hides it from everyone else right away, recruiters included, and turns recruiting off. You keep the card and its seasons.'
                      : 'Publish it to show it to your team. Turn recruiting on afterwards if you want recruiters to find you.'}
                  </Info>
                  <Button
                    label={card.visibility.published ? 'Unpublish' : 'Publish'}
                    variant={card.visibility.published ? 'secondary' : 'primary'}
                    size="sm"
                    onPress={card.visibility.published ? unpublish : publish}
                  />
                </GlassPanel>
              )}
              {error && <ErrorText>{error}</ErrorText>}
            </Gutter>

            {card && (
              <View>
                <SectionLabel>Your card</SectionLabel>
                <View style={styles.rows}>
                  <NavRow
                    icon="person"
                    title="Edit card"
                    sub="Change any field, then publish"
                    onPress={() => router.push('/card/editor')}
                  />
                  <NavRow
                    icon="upload"
                    title="Upload a new resume"
                    sub="We read it; you confirm each field"
                    onPress={() => router.push('/card/upload')}
                  />
                  <NavRow
                    icon="card"
                    title="Export as image"
                    sub="A PNG to share outside the app"
                    onPress={() => router.push('/card/export')}
                  />
                  <NavRow
                    icon="calendar"
                    title="Earlier seasons"
                    sub="Every card you published"
                    onPress={() => router.push('/card/history')}
                  />
                  <NavRow
                    icon="briefcase"
                    title="Contacts and recruiting"
                    sub="Who sees your details; open to recruiting"
                    onPress={() => router.push('/me/recruiting')}
                  />
                </View>
              </View>
            )}
          </>
        )}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tint: { backgroundColor: t.tint.pressed, borderColor: t.tint.pressed },
  grow: { flex: 1, gap: spacing.xs },
  status: { gap: spacing.tight, marginTop: spacing.none - spacing.sm },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.tight },
  stage: {
    alignItems: 'center',
    marginTop: spacing.none - spacing.sm,
    paddingTop: spacing.lg - spacing.tight,
    paddingBottom: spacing.xl - spacing['2xs'],
  },
  glow: {
    position: 'absolute',
    top: -GLOW.lift,
    alignSelf: 'center',
    width: GLOW.width,
    height: GLOW.height,
    opacity: 0.9,
  },
  aura: { position: 'absolute', opacity: 0 },
  stageEdge: { position: 'absolute', left: -spacing.md, right: -spacing.md, bottom: spacing.sm },
  tiles: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  panel: { padding: spacing.md, gap: spacing.snug },
  actions: { flexDirection: 'row', gap: spacing.sm },
  rows: { marginTop: spacing.sm },
}));
