import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  REPORT_REASONS,
  type CommunityKind,
  type CreateReportRequest,
  type ReportReason,
  type Role,
} from '@team-impact/contracts';
import { layout, radius, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { DangerButton } from '@/components/feed/form';
import { TitledSheet } from '@/components/feed/sheet';
import { ErrorText, IconButton } from '@/components/ui';
import { Button, Input, Text, makeStyles } from '@/ui';

export const REASON_LABEL: Record<ReportReason, string> = {
  bullying: 'Bullying or harassment',
  inappropriate_for_kids: 'Not OK around kids',
  private_information: 'Shares private information',
  impersonation: 'Pretending to be someone',
  spam: 'Spam or scam',
  other: 'Something else',
};

/**
 * Who the report form may offer to block: the item's author, unless they're staff posting in Team
 * Impact's own community, where a block wouldn't hide them (PRD §5, v2.4).
 */
export const blockable = (
  author: { id: string; firstName: string; role: Role },
  where: CommunityKind,
): ReportProps['author'] =>
  author.role === 'staff' && where === 'team_impact'
    ? undefined
    : { id: author.id, name: author.firstName };

const WHAT: Record<CreateReportRequest['target']['kind'], string> = {
  post: 'post',
  comment: 'comment',
  event: 'event',
  profile: 'profile',
  community: 'community',
};

/** The radio ring and its dot (mock-up `reason`). */
const RADIO = 24;
const RADIO_DOT = 10;

/** What the form did: a report hides that one item for you, a block everything by its author. */
export type ReportAction = 'report' | 'block';

type ReportProps = {
  target: CreateReportRequest['target'];
  /** Offer blocking the item's author from the same form (P2); see `blockable`. */
  author?: { id: string; name: string };
  /** After a report or block, e.g. to drop the item (or its author's items) from a feed. */
  onDone?: (action: ReportAction) => void;
  /** Just the muted flag, no surface (a post's action row). */
  quiet?: boolean;
};

/**
 * The report form (PRD §9, P5): pick a reason, add an optional note, send. Team Impact staff get
 * a ticket; the item is hidden for you at once and its author never learns who reported it.
 * `onDone` runs as soon as the report or block goes through; `onClose` is the confirmation's
 * Close button.
 */
export function ReportForm({
  target,
  author,
  onDone,
  onClose,
}: ReportProps & { onClose: () => void }) {
  const styles = useStyles();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = (kind: ReportAction, action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    action()
      .then(() => {
        setDone(message);
        onDone?.(kind);
      })
      .catch((e: Error) => setError(describeError(e)))
      .finally(() => setBusy(false));
  };

  const send = () =>
    reason &&
    run(
      'report',
      () => api.report({ target, reason, ...(note.trim() ? { note: note.trim() } : {}) }),
      `Thanks. Team Impact will review this ${WHAT[target.kind]}, and we’ve hidden it for you.`,
    );

  const block = () =>
    author &&
    run(
      'block',
      () => api.block(author.id),
      `${author.name} is blocked. You won’t see each other’s posts, comments or events. Undo this in Me › Safety.`,
    );

  if (done) {
    return (
      <>
        <Text color="secondary" accessibilityRole="alert">
          {done}
        </Text>
        <Button label="Close" onPress={onClose} />
      </>
    );
  }
  return (
    <>
      <Text color="secondary">
        Reports are private. The person you report never learns who sent it.
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Reason" style={styles.reasons}>
        {REPORT_REASONS.map((r) => {
          const on = reason === r;
          return (
            <Pressable
              key={r}
              onPress={() => setReason(r)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={({ pressed }) => [
                styles.reason,
                on && styles.reasonOn,
                pressed && !on && styles.reasonPressed,
              ]}
            >
              <Text weight="semibold" style={styles.grow}>
                {REASON_LABEL[r]}
              </Text>
              <View style={[styles.radio, on && styles.radioOn]}>
                {on && <View style={styles.radioDot} />}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Input
        label="Anything staff should know? (optional)"
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
      />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Send report" disabled={!reason || busy} onPress={send} />
      {author && (
        <DangerButton label={`Block ${author.name}`} icon="block" disabled={busy} onPress={block} />
      )}
    </>
  );
}

/**
 * The report form in a bottom sheet. It remounts on open, so each report starts fresh. `onDone`
 * runs once the sheet closes, so a feed reload can't pull the sheet away mid-confirmation.
 */
export function ReportSheet({
  visible,
  onClose,
  onDone,
  ...props
}: ReportProps & { visible: boolean; onClose: () => void }) {
  const [acted, setActed] = useState<ReportAction | null>(null);
  const close = () => {
    onClose();
    if (acted) onDone?.(acted);
    setActed(null);
  };
  return (
    <TitledSheet
      visible={visible}
      title={`Report this ${WHAT[props.target.kind]}`}
      accent={WHAT[props.target.kind]}
      onClose={close}
    >
      {visible && <ReportForm {...props} onDone={setActed} onClose={close} />}
    </TitledSheet>
  );
}

/** A flag button that opens the report sheet. Drop it next to any post, event, profile or community. */
export function ReportButton(props: ReportProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon="flag"
        label={`Report this ${WHAT[props.target.kind]}`}
        onPress={() => setOpen(true)}
        quiet={props.quiet}
      />
      <ReportSheet {...props} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const useStyles = makeStyles((t) => ({
  reasons: { gap: spacing.tight },
  reason: {
    minHeight: layout.minTouchTarget + spacing['2xs'],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.snug + spacing['2xs'],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    backgroundColor: t.stage.panel,
  },
  reasonOn: { borderColor: t.text.primary },
  reasonPressed: { backgroundColor: t.tint.pressed },
  grow: { flex: 1 },
  radio: {
    width: RADIO,
    height: RADIO,
    borderRadius: RADIO / 2,
    borderWidth: 2,
    borderColor: t.text.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: t.text.primary },
  radioDot: {
    width: RADIO_DOT,
    height: RADIO_DOT,
    borderRadius: RADIO_DOT / 2,
    backgroundColor: t.text.primary,
  },
}));
