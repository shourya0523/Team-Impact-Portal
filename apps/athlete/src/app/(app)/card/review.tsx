import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { ResumeExtraction, UpdateCardRequest } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { describeError } from '@/api/errors';
import { entryText, FIELD_LABEL, fieldText } from '@/components/cardData';
import { AcceptRow } from '@/components/cardflows/rows';
import {
  Async,
  EmptyState,
  ErrorText,
  FooterRow,
  Gutter,
  Info,
  Screen,
  SectionLabel,
} from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, Icon, makeStyles, Pill, Text, useStage, useTheme } from '@/ui';

/** Switch key for one proposed experience entry. */
const entryKey = (i: number) => `experience.${i}`;

/** What to tell the athlete when the reader got nothing out of the file. */
const FAILED_BECAUSE: Record<NonNullable<ResumeExtraction['failReason']>, string> = {
  unreadable: 'The file looks damaged or password-protected.',
  no_text: 'It looks like a scan, and we can’t read scans yet.',
  ocr_unavailable: 'We can’t read photos yet.',
  ocr_failed: 'Reading photos isn’t working right now.',
  nothing_found: 'We didn’t find any card fields in it.',
};

const SCREEN = { back: 'Upload', eyebrow: 'Impact Card', title: 'Check your resume' } as const;

/**
 * Every field the reader found, shown as plain text (never markup or links: it's untrusted), each
 * with its own accept switch. Fields the reader is unsure of are flagged "Check" and start off,
 * like experience entries, so the athlete has to look before accepting. Only accepted fields and
 * entries go into the card's draft.
 */
function Review({ extraction }: { extraction: ResumeExtraction }) {
  const styles = useStyles();
  const entries = extraction.fields.experience ?? [];
  const fieldKeys = extraction.needsReview.filter((k) => k !== 'experience');
  // Skills get their own section after experience, as on the card.
  const plainKeys = fieldKeys.filter((k) => k !== 'skills');
  const hasSkills = fieldKeys.includes('skills');
  const [accepted, setAccepted] = useState<Set<string>>(
    () => new Set(fieldKeys.filter((k) => !extraction.check.includes(k))),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acceptedEntries = entries.filter((_, i) => accepted.has(entryKey(i)));

  const confirm = () => {
    const fields = Object.fromEntries(
      fieldKeys.filter((k) => accepted.has(k)).map((k) => [k, extraction.fields[k]]),
    ) as UpdateCardRequest;
    if (acceptedEntries.length > 0) fields.experience = acceptedEntries;
    setBusy(true);
    api.confirmResume({ draftId: extraction.id, fields }).then(
      () => router.replace('/card/editor'),
      (e: unknown) => {
        setError(describeError(e));
        setBusy(false);
      },
    );
  };
  const toggle = (k: string) => (on: boolean) =>
    setAccepted((s) => {
      const next = new Set(s);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  const discard = () => {
    setBusy(true);
    api.discardResume().then(
      () => router.replace('/card'),
      (e: unknown) => {
        setError(describeError(e));
        setBusy(false);
      },
    );
  };
  const fieldRow = (k: (typeof fieldKeys)[number]) => (
    <AcceptRow
      key={k}
      label={FIELD_LABEL[k]}
      value={fieldText(extraction.fields[k])}
      flag={extraction.check.includes(k) ? 'Check' : undefined}
      on={accepted.has(k)}
      onChange={toggle(k)}
    />
  );

  return (
    <Screen
      {...SCREEN}
      accent="resume"
      footer={
        <FooterRow>
          <Button label="Discard" variant="secondary" stretch disabled={busy} onPress={discard} />
          <View style={styles.wide}>
            <Button
              label={`Use ${accepted.size} item${accepted.size === 1 ? '' : 's'}`}
              disabled={busy || accepted.size === 0}
              onPress={confirm}
            />
          </View>
        </FooterRow>
      }
    >
      <Gutter gap="snug">
        <Info label="Check each field" icon="lock">
          Only what you accept goes into your card, and it stays private until you publish. Accepted
          experience entries replace the ones on your card; you can edit or reorder them next.
        </Info>
        <View style={styles.badges}>
          <Pill tone="warn" label="Unconfirmed" />
          <Pill label={extraction.fileName} />
        </View>
        {(extraction.check.length > 0 || extraction.checkEntries.length > 0) && (
          <Text variant="small" color="secondary">
            We’re less sure of anything marked Check, so it starts off.
          </Text>
        )}
      </Gutter>
      <View>
        {plainKeys.map(fieldRow)}
        {entries.length > 0 && (
          <>
            <Gutter>
              <SectionLabel inGutter>{FIELD_LABEL.experience}</SectionLabel>
            </Gutter>
            <View style={styles.group}>
              {entries.map((e, i) => (
                <AcceptRow
                  key={entryKey(i)}
                  label={e.role}
                  value={entryText({ ...e, role: '' })}
                  flag={extraction.checkEntries.includes(i) ? 'Check' : undefined}
                  on={accepted.has(entryKey(i))}
                  onChange={toggle(entryKey(i))}
                />
              ))}
            </View>
          </>
        )}
        {hasSkills && (
          <>
            <Gutter>
              <SectionLabel inGutter>{FIELD_LABEL.skills}</SectionLabel>
            </Gutter>
            <View style={styles.group}>{fieldRow('skills')}</View>
          </>
        )}
      </View>
      <Gutter>
        {error && <ErrorText>{error}</ErrorText>}
        <Text variant="small" color="secondary">
          Next you can correct anything and add what’s missing before publishing.
        </Text>
      </Gutter>
    </Screen>
  );
}

/** The reader got nothing out of the file (mock-up CardReviewFailed). */
function Failed({ extraction }: { extraction: ResumeExtraction }) {
  const styles = useStyles();
  const stage = useStage();
  const theme = useTheme();
  const [error, setError] = useState<string | null>(null);
  const leave = (to: '/card/editor' | '/card/upload') =>
    api.discardResume().then(
      () => router.replace(to),
      (e: unknown) => setError(describeError(e)),
    );
  return (
    <Screen
      {...SCREEN}
      accent="resume"
      footer={
        <>
          <Button label="Fill it in myself" onPress={() => leave('/card/editor')} />
          <Button
            label="Upload a resume"
            variant="secondary"
            icon="upload"
            onPress={() => leave('/card/upload')}
          />
        </>
      }
    >
      <Gutter gap="sm">
        <View style={styles.medal}>
          <Icon name="doc" size={44} color={theme.stage.warn} />
        </View>
        <Text variant="display" size="lg" style={styles.center}>
          We couldn’t read{' '}
          <Text
            variant="display"
            size="lg"
            accessibilityRole="none"
            style={{ color: stage.accent }}
          >
            {extraction.fileName}
          </Text>
        </Text>
        {extraction.failReason && (
          <Text variant="lead" style={styles.center}>
            {FAILED_BECAUSE[extraction.failReason]}
          </Text>
        )}
        <Text color="secondary" style={styles.center}>
          Type your card in yourself. It only takes a few minutes.
        </Text>
        {error && <ErrorText>{error}</ErrorText>}
      </Gutter>
    </Screen>
  );
}

/** "/card/review": confirm what the reader found in the uploaded resume. */
export default function CardReview() {
  const { state } = useApi(() => api.myCard());
  if (state.status === 'ready' && state.data.pendingResume) {
    const extraction = state.data.pendingResume;
    return extraction.failed ? (
      <Failed extraction={extraction} />
    ) : (
      <Review extraction={extraction} />
    );
  }
  return (
    <Screen {...SCREEN} accent="resume">
      <Async state={state}>
        {() => (
          <Gutter>
            <EmptyState
              title="Nothing to check"
              action={{ label: 'Upload a resume', onPress: () => router.replace('/card/upload') }}
            >
              Upload a resume and what we read waits here for you.
            </EmptyState>
          </Gutter>
        )}
      </Async>
    </Screen>
  );
}

const MEDAL = 96;

const useStyles = makeStyles((t) => ({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.tight },
  wide: { flexGrow: 1.4, flexBasis: 0 },
  group: { marginTop: spacing.sm },
  center: { textAlign: 'center' },
  medal: {
    alignSelf: 'center',
    width: MEDAL,
    height: MEDAL,
    borderRadius: MEDAL / 2,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    backgroundColor: t.stage.panel,
    borderWidth: 1,
    borderColor: t.stage.panelEdge,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
