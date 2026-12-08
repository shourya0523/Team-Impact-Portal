import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Image, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { canExportCard, type CardFace } from '@team-impact/contracts';
import {
  AthleteCardFace,
  CARD_HEIGHT,
  CARD_WIDTH,
  type AthleteCardData,
  type CardSide,
} from '@team-impact/ui-primitives/native';
import { radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { exportCardData, fileNameFor } from '@/components/cardExport';
import { cardPng, download } from '@/components/cardPng';
import { shareCardFace } from '@/components/cardShare';
import { CardStage } from '@/components/card-stage';
import { Async, ErrorText, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, Card, Icon, Text, useSharePulse, useStage, useTheme } from '@/ui';

const MAX_PREVIEW = 270;
const SIDES: readonly CardSide[] = ['front', 'back'];
const SIDE_LABEL: Record<CardSide, string> = { front: 'Front', back: 'Back' };

/**
 * "/card/export": both faces of the published card as PNGs (PRD A8, TI-114). Every card holder
 * but teens can export (`canExportCard`): a teen's card stays with their team, so they get a note
 * and no export, and the API refuses them too. The API hands out the published face without
 * contact details. Images come from the flat card face, so tilt and shine never bake in: native
 * snapshots `AthleteCardFace` and opens the share sheet; the web draws the face on a canvas.
 */
export default function ExportCard() {
  const theme = useTheme();
  const { role } = useRole();
  return (
    <Screen back="Card" eyebrow="Impact Card" title="Export as image" accent="image">
      {role && canExportCard(role) ? (
        <ExportSides />
      ) : (
        <Gutter>
          <Card style={styles.note}>
            <Icon name="card" size={20} color={theme.text.primary} />
            <Text variant="small" color="secondary" style={styles.grow}>
              {role === 'teen'
                ? 'Your card stays with your team, so it can’t be exported.'
                : 'Your account has no Impact Card to export.'}
            </Text>
          </Card>
        </Gutter>
      )}
    </Screen>
  );
}

function ExportSides() {
  const { width } = useWindowDimensions();
  const { state } = useApi(() => api.cardExport());
  const previewW = Math.min(width - spacing.md * 2, MAX_PREVIEW);
  return (
    <Async state={state}>
      {({ face, fileName }) => (
        <>
          <Gutter>
            <Info label="What gets exported">
              Both sides of your published card, without your contact details.{' '}
              {Platform.OS === 'web' ? 'Download them' : 'Share them'} anywhere.
            </Info>
          </Gutter>
          {Platform.OS === 'web' ? (
            SIDES.map((side) => (
              <WebSide key={side} face={face} side={side} fileName={fileName} width={previewW} />
            ))
          ) : (
            <NativeSides face={face} fileName={fileName} width={previewW} />
          )}
        </>
      )}
    </Async>
  );
}

interface SideProps {
  side: CardSide;
  fileName: string;
  width: number;
}

function NativeSides({
  face,
  fileName,
  width,
}: {
  face: CardFace;
  fileName: string;
  width: number;
}) {
  const data = useMemo(() => exportCardData(face), [face]);
  return SIDES.map((side) => (
    <NativeSide key={side} data={data} side={side} fileName={fileName} width={width} />
  ));
}

/** The flat face is the preview and what gets captured, so what you see is what you share. */
function NativeSide({ data, side, fileName, width }: SideProps & { data: AthleteCardData }) {
  const face = useRef<ComponentRef<typeof View>>(null);
  const stage = useStage();
  const pulse = useSharePulse();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const share = () => {
    setBusy(true);
    setError(null);
    pulse.start();
    shareCardFace(face, fileNameFor(fileName, side))
      .then(
        () => pulse.done(true),
        (e: unknown) => {
          pulse.done(false);
          setError(e instanceof Error ? e.message : 'Couldn’t share your card. Try again.');
        },
      )
      .finally(() => setBusy(false));
  };
  const size = { width, height: (width * CARD_HEIGHT) / CARD_WIDTH };
  return (
    <View style={styles.side}>
      <Gutter>
        <SectionLabel inGutter>{SIDE_LABEL[side]}</SectionLabel>
      </Gutter>
      <CardStage tight>
        {/* The glow and pulse wrap the face; the face alone is captured, so neither is shared. */}
        <View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.halo,
              size,
              { backgroundColor: stage.glow, shadowColor: stage.glow },
              pulse.halo,
            ]}
          />
          <Animated.View style={pulse.card}>
            <AthleteCardFace ref={face} athlete={data} side={side} width={width} />
          </Animated.View>
        </View>
      </CardStage>
      <Gutter gap="sm">
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label={`Share the ${side} as PNG`}
          icon="share"
          variant={side === 'front' ? 'primary' : 'secondary'}
          disabled={busy}
          onPress={share}
        />
      </Gutter>
    </View>
  );
}

function WebSide({ face, side, fileName, width }: SideProps & { face: CardFace }) {
  const [png, setPng] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    cardPng(face, side).then(
      (url) => live && setPng(url),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [face, side]);

  return (
    <View style={styles.side}>
      <Gutter>
        <SectionLabel inGutter>{SIDE_LABEL[side]}</SectionLabel>
      </Gutter>
      <CardStage tight>
        {png ? (
          <Image
            source={{ uri: png }}
            accessibilityLabel={`The ${side} of your Impact Card as an image`}
            style={[styles.preview, { width, height: (width * CARD_HEIGHT) / CARD_WIDTH }]}
          />
        ) : (
          !error && <Text color="secondary">Drawing your card…</Text>
        )}
      </CardStage>
      <Gutter gap="sm">
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label={`Download the ${side} as PNG`}
          icon="download"
          variant={side === 'front' ? 'primary' : 'secondary'}
          disabled={!png}
          onPress={() => png && download(png, fileNameFor(fileName, side))}
        />
      </Gutter>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  grow: { flex: 1 },
  side: { gap: spacing.none },
  preview: { borderRadius: radius.box },
  halo: {
    position: 'absolute',
    top: spacing.none,
    left: spacing.none,
    opacity: 0,
    borderRadius: radius.box,
    shadowOpacity: 1,
    shadowRadius: spacing.lg,
    shadowOffset: { width: spacing.none, height: spacing.none },
  },
});
