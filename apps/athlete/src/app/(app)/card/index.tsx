import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { AthleteCard } from '@team-impact/ui-primitives/native';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { toCardData } from '@/components/cardData';
import { Async, ErrorText, Gutter, Screen, SectionLabel, Info } from '@/components/ui';
import { shortDate } from '@/components/format';
import { useApi } from '@/hooks/useApi';
import {
  Pill,
  Button,
  Card,
  Icon,
  Text,
  useReducedMotion,
  type IconName,
  makeStyles,
  useTheme,
  useLightTeam,
} from '@/ui';

/** Widest the card gets on tablets and web. */
const MAX_CARD_WIDTH = 360;

function Row({
  icon,
  label,
  detail,
  href,
}: {
  icon: IconName;
  label: string;
  detail: string;
  href: Href;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Card onPress={() => router.push(href)} label={label} style={styles.row}>
      <Icon name={icon} size={20} color={theme.text.primary} />
      <View style={styles.grow}>
        <Text weight="semibold">{label}</Text>
        <Text variant="small" color="secondary">
          {detail}
        </Text>
      </View>
      <Icon name="chevron" size={18} color={theme.text.muted} />
    </Card>
  );
}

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
  const cardWidth = Math.min(width - spacing.md * 2, MAX_CARD_WIDTH);

  const done = {
    ok: () => {
      setError(null);
      reload();
    },
    fail: (e: Error) => setError(e.message),
  };
  const publish = () => api.publishCard().then(done.ok, done.fail);
  const unpublish = () => api.unpublishCard().then(done.ok, done.fail);

  return (
    <Screen eyebrow="Impact Card" title="My card">
      <Async state={state}>
        {({ card, draft, pendingResume }) => (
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
                <View style={styles.badges}>
                  <Pill
                    tone={card.visibility.published ? 'neutral' : 'attention'}
                    label={card.visibility.published ? 'Published' : 'Not published'}
                  />
                  {card.visibility.openToRecruiting && <Pill label="Open to recruiting" />}
                  <Pill label={`Season ${card.season} · updated ${shortDate(card.updatedAt)}`} />
                </View>
                <View style={styles.cardWrap}>
                  <AthleteCard
                    athlete={toCardData(card, card.contact)}
                    width={cardWidth}
                    reduceMotion={reduceMotion}
                  />
                </View>
                <Text variant="small" color="secondary" style={styles.center}>
                  Tap or swipe the card to see the back.
                </Text>
              </>
            ) : (
              <Card>
                <Text variant="display" size="sm" color="ink">
                  Build your card
                </Text>
                <Text color="secondary">
                  Your Impact Card is your resume here. Upload one and we’ll fill in what we can, or
                  type it in yourself. You check everything before anyone sees it.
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
              </Card>
            )}

            {draft && (
              <Card>
                <Text weight="semibold">You have unpublished changes</Text>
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
              </Card>
            )}
            {card && !draft && (
              <Card>
                <Text weight="semibold">
                  {card.visibility.published ? 'Visible to your team' : 'Only you see this card'}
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
              </Card>
            )}
            {error && <ErrorText>{error}</ErrorText>}

            {card && (
              <>
                <SectionLabel>Your card</SectionLabel>
                <Row
                  icon="person"
                  label="Edit card"
                  detail="Change any field, then publish"
                  href="/card/editor"
                />
                <Row
                  icon="plus"
                  label="Upload a new resume"
                  detail="We read it; you confirm each field"
                  href="/card/upload"
                />
                <Row
                  icon="card"
                  label="Export as image"
                  detail="A PNG to share outside the app"
                  href="/card/export"
                />
                <Row
                  icon="calendar"
                  label="Earlier seasons"
                  detail="Every card you published"
                  href="/card/history"
                />
                <Row
                  icon="briefcase"
                  label="Contacts and recruiting"
                  detail="Who sees your details; open to recruiting"
                  href="/me/recruiting"
                />
              </>
            )}
          </Gutter>
        )}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tint: { backgroundColor: t.tint.pressed, borderColor: t.tint.pressed },
  grow: { flex: 1, gap: spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cardWrap: { alignItems: 'center', paddingVertical: spacing.sm },
  center: { textAlign: 'center' },
  actions: { flexDirection: 'row', gap: spacing.sm },
}));
