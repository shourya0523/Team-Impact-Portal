import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { MyReport } from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { blockedRow } from '@/components/blockedRow';
import { shortDate } from '@/components/format';
import { REASON_LABEL } from '@/components/Report';
import { Async, ErrorText, Gutter, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, GlassPanel, Icon, makeStyles, Pill, RingAvatar, Text, useTheme } from '@/ui';

const TARGET_LABEL: Record<MyReport['target']['kind'], string> = {
  post: 'A post',
  comment: 'A comment',
  event: 'An event',
  profile: 'A profile',
  community: 'A community',
};

/** Who you've blocked (P2). Unblocking brings their posts back for both of you. */
function Blocked() {
  const styles = useStyles();
  const { state, reload } = useApi(() => api.blocks());
  const [error, setError] = useState<string | null>(null);
  const unblock = (userId: string) =>
    api.unblock(userId).then(reload, (e: unknown) => setError(describeError(e)));
  return (
    <Async state={state}>
      {(blocks) => (
        <View>
          {blocks.length === 0 ? (
            <Text color="secondary" style={styles.empty}>
              You haven’t blocked anyone. Block someone from the flag on their post.
            </Text>
          ) : (
            blocks.map((b, i) => {
              const row = blockedRow(b);
              return (
                <View key={b.user.id} style={[styles.row, i > 0 && styles.top]}>
                  <RingAvatar
                    name={row.name}
                    initials={row.initials}
                    size={layout.avatar.md}
                    uri={b.user.avatarUrl}
                  />
                  <View style={styles.grow}>
                    <Text variant="lead" weight="semibold">
                      {row.name}
                    </Text>
                    <Text variant="small" color="muted">
                      {row.detail}
                    </Text>
                  </View>
                  <Button
                    label="Unblock"
                    variant="secondary"
                    size="sm"
                    onPress={() => unblock(b.user.id)}
                  />
                </View>
              );
            })
          )}
          {error && (
            <Gutter>
              <ErrorText>{error}</ErrorText>
            </Gutter>
          )}
        </View>
      )}
    </Async>
  );
}

/** What you've reported and whether staff have looked at it yet (never their decision). */
function Reports() {
  const styles = useStyles();
  const theme = useTheme();
  const { state } = useApi(() => api.myReports());
  return (
    <Async state={state}>
      {(reports) => (
        <View>
          {reports.length === 0 ? (
            <Text color="secondary" style={styles.empty}>
              No reports. Use the flag on a post, community or profile if something isn’t right.
            </Text>
          ) : (
            reports.map((r, i) => (
              <View key={r.id} style={[styles.row, i > 0 && styles.top]}>
                <Icon name="flag" size={26} color={theme.text.muted} />
                <View style={styles.grow}>
                  <Text variant="lead" weight="semibold">
                    {TARGET_LABEL[r.target.kind]} · {REASON_LABEL[r.reason]}
                  </Text>
                  <Text variant="small" color="muted">
                    Sent {shortDate(r.createdAt)}
                  </Text>
                </View>
                {/* Waiting on staff, or looked at: never their decision. */}
                <Pill
                  label={r.status === 'open' ? 'Under review' : 'Reviewed'}
                  tone={r.status === 'open' ? 'warn' : 'good'}
                />
              </View>
            ))
          )}
        </View>
      )}
    </Async>
  );
}

/** P3: hidden at once, erased after 30 days. Asks twice. */
function DeleteAccount() {
  const styles = useStyles();
  const { role, setRole, setMe } = useRole();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role === 'staff') {
    return (
      <GlassPanel style={styles.panel}>
        <Text color="secondary">Staff accounts are closed by Team Impact, not from the app.</Text>
      </GlassPanel>
    );
  }

  const remove = () => {
    setBusy(true);
    api.deleteAccount().then(
      () => {
        setMe(null);
        setRole(null);
        router.replace('/welcome');
      },
      (e: unknown) => {
        setError(describeError(e));
        setBusy(false);
      },
    );
  };

  return (
    <GlassPanel style={styles.panel}>
      <Text variant="lead" weight="semibold">
        Delete my account
      </Text>
      <Text variant="small" color="secondary">
        Your profile, posts and card disappear right away and are erased for good after 30 days.
        {role === 'parent' ? ' Your children’s profiles are deleted with your account.' : ''}
      </Text>
      {confirming ? (
        <View style={styles.buttons}>
          <Button
            label="Keep account"
            variant="secondary"
            size="sm"
            stretch
            onPress={() => setConfirming(false)}
          />
          <Button
            label="Delete for good"
            variant="danger"
            size="sm"
            stretch
            disabled={busy}
            onPress={remove}
          />
        </View>
      ) : (
        <Button label="Delete account" variant="secondary" onPress={() => setConfirming(true)} />
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </GlassPanel>
  );
}

/** "/me/safety": blocked people, your reports, and deleting your account (PRD §9; HfSafety). */
export default function Safety() {
  const styles = useStyles();
  return (
    <Screen back="Me" eyebrow="Me" title="Safety" accent>
      <View style={styles.section}>
        <SectionLabel>Blocked</SectionLabel>
        <Blocked />
      </View>
      <View style={styles.section}>
        <SectionLabel>Your reports</SectionLabel>
        <Reports />
      </View>
      <View style={styles.section}>
        <SectionLabel>Account</SectionLabel>
        <Gutter>
          <DeleteAccount />
        </Gutter>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  section: { gap: spacing.xs, marginTop: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.snug,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.snug,
  },
  top: { borderTopWidth: 1, borderTopColor: t.hairline },
  grow: { flex: 1 },
  empty: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  panel: { padding: spacing.md, gap: spacing.snug },
  buttons: { flexDirection: 'row', gap: spacing.sm },
}));
