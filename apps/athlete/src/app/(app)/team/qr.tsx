import { createURL } from 'expo-linking';
import { useRef, useState } from 'react';
import { Share, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import type { QrCodeLifetime, TeamQrCode } from '@team-impact/contracts';
import { colors, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { dateTime, shortDate } from '@/components/format';
import { savePng } from '@/components/savePng';
import { TitleBlock } from '@/components/stage';
import { formatShortCode, fullName, NoTeam, useTeamId } from '@/components/team';
import { PageBar, PersonLine, SectionTitle } from '@/components/team/kit';
import { Async, ErrorText, Gutter, Screen, SectionLabel, Segmented } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, Icon, Input, LitBorder, makeStyles, Pill, Text, useStage, useTheme } from '@/ui';

const QR_SIZE = 208;
/** The joined list's avatars (mock-up `joined`, 36). */
const JOINED = 36;

const LIFETIMES: { value: QrCodeLifetime; label: string }[] = [
  { value: 'tonight', label: 'Tonight' },
  { value: 'day', label: '24 hours' },
  { value: 'week', label: 'A week' },
];

/** What the code encodes and what "Share link" sends: the app opens it on the scan screen. */
const joinLink = (shortCode: string) => createURL('/scan', { queryParams: { code: shortCode } });

const isLive = (c: TeamQrCode, now = Date.now()) =>
  c.revokedAt === null && Date.parse(c.expiresAt) > now;

/** react-native-svg's `toDataURL` gives a base64 PNG on native and web alike. */
type SvgRef = { toDataURL: (callback: (base64: string) => void) => void };

/** Who joined through one code. The coach can remove anyone from the roster. */
function Joins({ codeId, inPanel }: { codeId: string; inPanel?: boolean }) {
  const styles = useStyles();
  const { state, reload } = useApi(() => api.qrCodeJoins(codeId), [codeId]);
  return (
    <Async state={state} onRetry={reload}>
      {(joins) =>
        joins.length ? (
          <View style={inPanel ? styles.ruled : undefined}>
            {joins.map((j) => (
              <PersonLine
                key={j.user.id}
                name={fullName(j.user)}
                uri={j.user.avatarUrl}
                size={JOINED}
                detail={`Joined ${shortDate(j.joinedAt)}`}
                top={false}
                gutter={!inPanel}
              />
            ))}
          </View>
        ) : (
          <Text variant="small" color="muted" style={inPanel ? styles.ruled : styles.pad}>
            Nobody has joined with this code yet.
          </Text>
        )
      }
    </Async>
  );
}

function LiveCode({ code, onRevoke }: { code: TeamQrCode; onRevoke: () => void }) {
  const styles = useStyles();
  const stage = useStage();
  const svg = useRef<SvgRef | null>(null);
  const [showJoins, setShowJoins] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = joinLink(code.shortCode);
  const fileName = `team-code-${code.shortCode}.png`;

  const exportPng = () =>
    svg.current?.toDataURL((base64) => {
      savePng(base64, fileName).catch((e: Error) => setError(e.message));
    });
  const [revoking, setRevoking] = useState(false);
  // On success the list reloads and this card moves to "Earlier codes", so only a failure resets.
  const revoke = () => {
    setRevoking(true);
    setError(null);
    api.revokeQrCode(code.id).then(onRevoke, (e: Error) => {
      setRevoking(false);
      setError(e.message);
    });
  };

  return (
    <LitBorder contentStyle={styles.panel}>
      <View style={styles.between}>
        <Text variant="display" size="sm" accessibilityRole="header" style={styles.grow}>
          {code.label ?? 'Team code'}
        </Text>
        <Pill label={`${code.joinCount} joined`} tone="good" />
      </View>
      {/* Black on white in both themes, so every camera reads it (and the PNG prints). */}
      <View
        style={styles.qrRing}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`QR code to join the team. Code ${formatShortCode(code.shortCode)}`}
      >
        <View style={styles.qr}>
          <QRCode
            value={link}
            size={QR_SIZE}
            color={colors.black}
            backgroundColor={colors.white}
            quietZone={spacing.snug}
            ecl="M"
            getRef={(ref: SvgRef | null) => {
              svg.current = ref;
            }}
          />
        </View>
      </View>
      <View style={styles.center}>
        <Text variant="small" color="muted">
          Or type the code
        </Text>
        <Text variant="numeral" size="ticket" style={{ color: stage.accent }} selectable>
          {formatShortCode(code.shortCode)}
        </Text>
        <Text variant="label" weight="semibold" selectable numberOfLines={1} style={styles.link}>
          Join link ending {link.match(/\/scan.*$/)?.[0] ?? link}
        </Text>
        <Text variant="small" color="muted" style={styles.centerText}>
          Joins straight away, no approval. Expires {dateTime(code.expiresAt)}.
        </Text>
      </View>
      <View style={styles.buttons}>
        <Button
          label="Share link"
          icon="share"
          size="sm"
          stretch
          onPress={() =>
            Share.share({ message: `Join our team on Team IMPACT: ${link}` }).catch(() => undefined)
          }
        />
        <Button
          label="Export PNG"
          icon="download"
          variant="secondary"
          size="sm"
          stretch
          onPress={exportPng}
        />
      </View>
      <View style={styles.buttons}>
        <Button
          label={showJoins ? 'Hide who joined' : 'Who joined'}
          variant="secondary"
          size="sm"
          stretch
          onPress={() => setShowJoins((v) => !v)}
        />
        <Button
          label={revoking ? 'Turning off…' : 'Turn off'}
          variant="secondary"
          size="sm"
          stretch
          disabled={revoking}
          accessibilityLabel={`Turn off ${code.label ?? 'the team code'}`}
          onPress={revoke}
        />
      </View>
      {showJoins && <Joins codeId={code.id} inPanel />}
      {error && <ErrorText>{error}</ErrorText>}
    </LitBorder>
  );
}

function PastCode({ code, top }: { code: TeamQrCode; top: boolean }) {
  const styles = useStyles();
  const theme = useTheme();
  const [showJoins, setShowJoins] = useState(false);
  const ended = code.revokedAt
    ? `Turned off ${shortDate(code.revokedAt)}`
    : `Expired ${shortDate(code.expiresAt)}`;
  return (
    <View style={top ? styles.hairline : undefined}>
      <View style={styles.row}>
        <Icon name="qr" size={26} color={theme.text.muted} />
        <View style={styles.grow}>
          <Text variant="lead" weight="semibold">
            {code.label ?? formatShortCode(code.shortCode)}
          </Text>
          <Text variant="small" color="muted">
            {ended} · {code.joinCount} joined · by {fullName(code.createdBy)}
          </Text>
        </View>
        <Button
          label={showJoins ? 'Hide' : 'Who joined'}
          variant="ghost"
          size="sm"
          onPress={() => setShowJoins((v) => !v)}
        />
      </View>
      {showJoins && <Joins codeId={code.id} />}
    </View>
  );
}

function NewCode({ teamId, onCreated }: { teamId: string; onCreated: () => void }) {
  const styles = useStyles();
  const [label, setLabel] = useState('');
  const [lifetime, setLifetime] = useState<QrCodeLifetime>('week');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = () => {
    setBusy(true);
    api.createQrCode(teamId, { lifetime, label: label.trim() || undefined }).then(
      () => {
        setBusy(false);
        setLabel('');
        setError(null);
        onCreated();
      },
      (e: Error) => {
        setBusy(false);
        setError(e.message);
      },
    );
  };
  return (
    <>
      <SectionTitle title="Make a new code" accent="new code" />
      <Gutter>
        <Input
          label="Label (optional)"
          placeholder="Parents’ night"
          value={label}
          onChangeText={setLabel}
          maxLength={60}
        />
      </Gutter>
      <View style={styles.tight}>
        <SectionLabel>Works for</SectionLabel>
        <Gutter>
          <Segmented
            label="How long the code works"
            value={lifetime}
            onChange={setLifetime}
            options={LIFETIMES}
          />
        </Gutter>
      </View>
      <Gutter>
        {error && <ErrorText>{error}</ErrorText>}
        <Button
          label={busy ? 'Making…' : 'Make code'}
          icon="plus"
          variant="secondary"
          disabled={busy}
          onPress={create}
        />
      </Gutter>
    </>
  );
}

/**
 * "/team/qr": the fast lane. Anyone who scans a live code (or types its short code) joins the
 * team straight away, so codes are short-lived and the coach can turn one off at any time.
 */
export default function CoachQR() {
  const teamId = useTeamId();
  const codes = useApi(() => (teamId ? api.qrCodes(teamId) : Promise.resolve(null)), [teamId]);
  return (
    <Screen title="QR codes" bar={<PageBar label="Team" />}>
      <TitleBlock eyebrow="Team" title="QR codes" accent="codes" />
      <Async state={codes.state} onRetry={codes.reload}>
        {(list) => {
          if (!list || !teamId) {
            return (
              <Gutter>
                <NoTeam />
              </Gutter>
            );
          }
          const live = list.filter((c) => isLive(c));
          const past = list.filter((c) => !isLive(c));
          return (
            <>
              <Gutter>
                {live.length === 0 && (
                  <Text color="secondary">No live codes. Make one for your next meeting.</Text>
                )}
                {live.map((c) => (
                  <LiveCode key={c.id} code={c} onRevoke={codes.reload} />
                ))}
              </Gutter>
              <NewCode teamId={teamId} onCreated={codes.reload} />
              {past.length > 0 && (
                <View>
                  <SectionLabel>Earlier codes</SectionLabel>
                  {past.map((c, i) => (
                    <PastCode key={c.id} code={c} top={i > 0} />
                  ))}
                </View>
              )}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  grow: { flex: 1, gap: spacing['2xs'] },
  pad: { paddingHorizontal: spacing.md },
  panel: { padding: spacing.md, gap: spacing.snug },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  // The mock-up's soft ring round the white code.
  qrRing: {
    alignSelf: 'center',
    padding: spacing.tight,
    borderRadius: radius.box + spacing.tight,
    backgroundColor: t.stage.ring,
  },
  qr: { borderRadius: radius.box, overflow: 'hidden', backgroundColor: colors.white },
  center: { alignItems: 'center', gap: spacing.xs },
  centerText: { textAlign: 'center' },
  link: { maxWidth: '100%' },
  buttons: { flexDirection: 'row', gap: spacing.snug },
  ruled: { borderTopWidth: 1, borderTopColor: t.hairline, paddingTop: spacing.xs },
  hairline: { borderTopWidth: 1, borderTopColor: t.hairline },
  tight: { gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
}));
