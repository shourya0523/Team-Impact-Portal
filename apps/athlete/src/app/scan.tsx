import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { codeFromScan, type QrCodePreview, sportLine } from '@team-impact/contracts';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { shortDate } from '@/components/format';
import { NOT_A_CODE, qrProblem, type QrProblem } from '@/components/join';
import { QrScanner } from '@/components/QrScanner';
import { Field, Panel, PanelLabel } from '@/components/start/controls';
import { Col, FlowTitle } from '@/components/start/kit';
import { ErrorText, Info, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { monogram } from '@/theme';
import { Button, Icon, makeStyles, RingAvatar, Text, useLightTeam, useStage, useTheme } from '@/ui';
import { TopBar } from '@/components/stage';

const teamLabel = (p: QrCodePreview) => `${p.team.college.name.split(' ')[0]} ${p.team.name}`;

const CREST = layout.avatar.lg - spacing.sm;

/** A dead or bad code (mock-up HfScanProblem): what happened, in the attention tint. */
function ProblemCard({ problem }: { problem: QrProblem }) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <View style={styles.problem} accessibilityRole="alert">
      <Icon name="flag" size={30} color={theme.attention.text} />
      <Text variant="display" size="md">
        {problem.title}
      </Text>
      <Text weight="medium">{problem.body}</Text>
    </View>
  );
}

/** The team behind a live code (mock-up `foundcard`). */
function FoundCard({ preview }: { preview: QrCodePreview }) {
  const styles = useStyles();
  const theme = useTheme();
  const name = teamLabel(preview);
  return (
    <Panel lit>
      <PanelLabel color={theme.stage.good}>Code found</PanelLabel>
      <View style={styles.team}>
        <RingAvatar
          decorative
          name={name}
          initials={monogram(name)}
          uri={preview.team.logoUrl}
          size={CREST}
          lead
        />
        <View style={styles.grow}>
          <Text variant="display" size="md">
            {name}
          </Text>
          <Text variant="small" weight="medium" color="muted">
            {sportLine(preview.team)}
          </Text>
        </View>
      </View>
      <Text variant="small" weight="medium" color="muted">
        Shared by Coach {preview.sharedBy.lastName} · expires {shortDate(preview.expiresAt)}
      </Text>
    </Panel>
  );
}

/**
 * "/scan": join a team from the coach's QR code, the fast lane: a live code puts you on the team
 * with no approval (qr-codes contract). The camera reads the QR; typing the code under it is the
 * fallback when the camera is blocked or missing. `?code=` arrives from a scanned link or after
 * signing up.
 */
export default function ScanQR() {
  const styles = useStyles();
  const theme = useTheme();
  const stage = useStage();
  const params = useLocalSearchParams<{ code?: string }>();
  const { me, role, setMe, devSignIn } = useRole();
  const [typed, setTyped] = useState(params.code ?? '');
  /** The cleaned-up code that `preview` belongs to; joining and sign-up use this one. */
  const [code, setCode] = useState<string | null>(null);
  const [preview, setPreview] = useState<QrCodePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<QrProblem | null>(null);
  /** How the code comes in. The camera is the default; typing is the fallback, and the only way
   *  in when the camera is blocked or missing. */
  const [mode, setMode] = useState<'camera' | 'typing'>(params.code ? 'typing' : 'camera');
  /**
   * Counts lookups, so only the latest one's answer is used: an older, slower response (a link's
   * code, then a scan) must not replace a newer one. Starting over or a bad scan counts too.
   */
  const lookups = useRef(0);

  const lookUp = (value = typed) => {
    if (!value.trim()) return;
    const run = ++lookups.current;
    const found = codeFromScan(value);
    setPreview(null);
    if (!found) {
      setBusy(false);
      return setProblem(NOT_A_CODE);
    }
    setBusy(true);
    setProblem(null);
    api.qrPreview(found).then(
      (p) => {
        if (run !== lookups.current) return;
        setCode(found);
        setPreview(p);
        setBusy(false);
      },
      (e: unknown) => {
        if (run !== lookups.current) return;
        setProblem(qrProblem(e));
        setBusy(false);
      },
    );
  };

  /**
   * A scan: a Team IMPACT code is looked up like a typed one; anything else says so. The code also
   * goes into `typed`, so "Try again" (which re-reads `typed`) works after a scan too.
   */
  const onScan = (found: string | null) => {
    if (!found) {
      lookups.current++;
      return setProblem(NOT_A_CODE);
    }
    setTyped(found);
    lookUp(found);
  };

  // A code in the link (or carried through sign-up) is looked up straight away.
  useEffect(() => {
    if (params.code) lookUp(params.code);
  }, [params.code]);

  const join = () => {
    if (!code || !preview) return;
    setBusy(true);
    setProblem(null);
    api
      .joinWithQr(code)
      .then(() => api.me())
      .then(
        (updated) => {
          setMe(updated);
          // The earned moment: the Signed screen stamps it, then offers the next step.
          router.replace({ pathname: '/signed', params: { teamId: preview.team.id } });
        },
        (e: unknown) => {
          setProblem(qrProblem(e));
          setBusy(false);
        },
      );
  };

  const startOver = () => {
    lookups.current++;
    setPreview(null);
    setCode(null);
    setProblem(null);
    setTyped('');
  };

  const canJoin = role === 'athlete' || role === 'parent' || role === 'teen';
  // The code's team lights the stage while it's on screen.
  useLightTeam(preview ? preview.team.color : undefined);

  const typing = mode === 'typing';
  const fieldState = preview ? 'ok' : problem && typed.trim() ? 'error' : undefined;

  const footer = problem ? (
    <>
      {problem.next === 'retry' && (
        <Button label="Try again" onPress={() => (preview ? join() : lookUp())} />
      )}
      {problem.next === 'enter' && (
        <Button label="Enter the app" onPress={() => role && router.replace(firstTab(role))} />
      )}
      {problem.next === 'other' && (
        <>
          <Button label="Try another code" onPress={startOver} />
          {/* Signed out, finding a team starts with an account. */}
          <Button
            label="Find your team instead"
            variant="secondary"
            onPress={() => router.push(me ? '/onboarding/find-team' : '/sign-up')}
          />
        </>
      )}
    </>
  ) : preview ? (
    <>
      {me && canJoin && (
        <Button
          label={busy ? 'Joining…' : `Join ${teamLabel(preview)}`}
          disabled={busy}
          onPress={join}
        />
      )}
      {!me && code && (
        <Button
          label="Create an account to join"
          onPress={() => router.push({ pathname: '/sign-up', params: { qr: code } })}
        />
      )}
      <Button label="Use a different code" variant="secondary" onPress={startOver} />
    </>
  ) : !typing ? (
    <Button label="Type the code instead" variant="secondary" onPress={() => setMode('typing')} />
  ) : undefined;

  return (
    <Screen flush title="Scan a team QR code" bar={<TopBar back="Back" logo />} footer={footer}>
      <View style={styles.page}>
        <FlowTitle eyebrow="Fast lane" text="Scan a team QR code" accent="QR code" size="lg" />

        {/* The camera hides while a lookup runs: it switches off, and comes back fresh after
            "Try another code". `paused` only matters if it ever stays on screen. */}
        {!preview && !problem && !typing && (
          <Col>
            {busy ? (
              <ActivityIndicator
                color={theme.text.primary}
                accessibilityLabel="Looking up the code"
              />
            ) : (
              <QrScanner paused={busy} onScan={onScan} />
            )}
          </Col>
        )}

        {typing && (
          <>
            <Col gap="sm">
              <Text>Type the code printed under the coach’s QR.</Text>
              <Info label="About team codes">
                Codes last up to a week, and the coach can turn one off at any time.
              </Info>
            </Col>
            <Col gap="sm" style={styles.below}>
              <Field
                label="Team code"
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!busy}
                state={fieldState}
                onSubmitEditing={() => lookUp()}
              />
              {busy ? (
                <ActivityIndicator
                  color={theme.text.primary}
                  accessibilityLabel="Looking up the code"
                />
              ) : (
                !problem && (
                  <View style={styles.pair}>
                    <Button
                      label="Find team"
                      variant="secondary"
                      size="sm"
                      stretch
                      disabled={!typed.trim()}
                      onPress={() => lookUp()}
                    />
                    <Button
                      label="Use the camera"
                      variant="ghost"
                      size="sm"
                      stretch
                      onPress={() => {
                        startOver();
                        setMode('camera');
                      }}
                    />
                  </View>
                )
              )}
            </Col>
          </>
        )}

        {preview && <FoundCard preview={preview} />}
        {problem && (
          <Col>
            <ProblemCard problem={problem} />
          </Col>
        )}

        {preview && !problem && me && canJoin && (
          <Col>
            <Text>
              A coach’s code{' '}
              <Text weight="semibold" style={{ color: stage.accent }}>
                skips the wait
              </Text>
              . You join straight away.
            </Text>
          </Col>
        )}

        {preview && me && !canJoin && (
          <Col>
            <ErrorText>Team codes are for athletes, parents and teammates.</ErrorText>
          </Col>
        )}

        {preview && !me && code && (
          <Col>
            <Text>Create your account first. You’ll come straight back here and join.</Text>
            <Button
              label="I already have an account"
              variant="ghost"
              size="sm"
              onPress={() =>
                router.push(
                  devSignIn
                    ? '/dev-sign-in'
                    : { pathname: '/sign-in', params: { next: `/scan?code=${code}` } },
                )
              }
            />
          </Col>
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  page: { gap: spacing.md, paddingTop: spacing.snug + spacing['2xs'] },
  below: { marginTop: spacing.xs },
  pair: { flexDirection: 'row', gap: spacing.sm + spacing['2xs'] },
  team: { flexDirection: 'row', alignItems: 'center', gap: spacing.snug + spacing['2xs'] },
  grow: { flex: 1 },
  problem: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.box,
    backgroundColor: t.attention.tint,
    borderWidth: 1,
    borderColor: t.attention.tintBorder,
  },
}));
