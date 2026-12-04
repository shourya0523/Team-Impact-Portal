import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  ageBand,
  ageOn,
  CURRENT_TERMS_VERSION,
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENT_NAMES,
  LEGAL_DOCUMENTS,
  type SelfSignupRole,
  type SignupRequest,
} from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { auth, AuthError, authMessage } from '@/api/auth';
import {
  CheckRow,
  errorMessage,
  formatDateInput,
  isCompleteDate,
  OptionRow,
} from '@/components/signup';
import { Field, Panel, PanelLabel } from '@/components/start/controls';
import { Col, FlowTitle, Half, StepHead } from '@/components/start/kit';
import { ErrorText, Info, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { Button, Text, makeStyles, useStage } from '@/ui';
import { StatusNote, TopBar } from '@/components/stage';

/** Adults pick one of these; 13–17 year olds are always teammates (`teen`). */
const ADULT_ROLES: { id: Exclude<SelfSignupRole, 'teen'>; label: string; note: string }[] = [
  { id: 'athlete', label: 'Athlete', note: 'On a college team' },
  { id: 'parent', label: 'Parent or guardian', note: 'Your child is on a team' },
  { id: 'alumni_athlete', label: 'Alumni athlete', note: 'You played in college' },
  { id: 'alumni_mentor', label: 'Alumni mentor', note: 'A Team IMPACT kid, back to mentor' },
];

type Step = 'birth' | 'role' | 'teen' | 'account';

/**
 * "/sign-up": birth date first, because it decides everything else. Under 13 never gets an
 * account (a parent signs up and adds them); 13–17 signs up as a teammate and confirms a parent or
 * guardian agreed; adults pick their role. Coaches join from their invite email and recruiters on
 * the portal. `?qr=<code>` returns to the scanned team afterwards. The request names the version
 * of the Terms, Privacy Policy and Acceptable Use Policy shown here, and the API stores it with the
 * acceptance (TI-107).
 */
export default function SignUp() {
  const styles = useStyles();
  const stage = useStage();
  const { qr } = useLocalSearchParams<{ qr?: string }>();
  const { setMe, setRole, devSignIn } = useRole();
  const [step, setStep] = useState<Step>('birth');
  const [birthDate, setBirthDate] = useState('');
  const [role, setChosen] = useState<SelfSignupRole | null>(null);
  const [parentAgreed, setParentAgreed] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  /** "13 to 17?" under the birthday: a line on how teens join (the age still comes from the date). */
  const [teenHint, setTeenHint] = useState(false);

  const isTeen = role === 'teen';
  const steps: Step[] = isTeen ? ['birth', 'teen', 'account'] : ['birth', 'role', 'account'];

  const afterBirth = () => {
    setError(null);
    const age = ageOn(birthDate);
    if (Number.isNaN(age) || age < 0 || age > 120) {
      setError('Check your birth date: year, month, day.');
      return;
    }
    const band = ageBand(age);
    if (band === 'child') {
      // No account under 13, and nothing typed is kept.
      setBirthDate('');
      router.replace('/onboarding/under-13');
      return;
    }
    if (band === 'teen') {
      setChosen('teen');
      setStep('teen');
    } else {
      if (role === 'teen') setChosen(null);
      setStep('role');
    }
  };

  const submit = () => {
    if (!role) return;
    const body: SignupRequest = {
      email,
      password,
      firstName,
      lastName,
      birthDate,
      role,
      acceptTerms: acceptTerms as true,
      termsVersion: CURRENT_TERMS_VERSION,
      ...(isTeen ? { parentAgreed: true as const } : {}),
    };
    setSending(true);
    setError(null);
    if (!devSignIn) {
      // The real API: nobody is signed in until the emailed link is opened (docs/auth.md). The
      // API checks the age and role again and records the terms it serves (TI-107).
      auth
        .signUp({
          email: email.trim(),
          password,
          firstName,
          lastName,
          birthDate,
          role,
          ...(isTeen ? { parentAgreed: true as const } : {}),
        })
        .then(
          () =>
            router.replace({
              pathname: '/check-email',
              params: { email: email.trim(), ...(qr ? { next: `/scan?code=${qr}` } : {}) },
            }),
          (e: unknown) => {
            // A refusal about the birth date or role belongs on those steps.
            if (e instanceof AuthError && e.field === 'birthDate') setStep('birth');
            if (e instanceof AuthError && e.field === 'accountType') setStep('role');
            setError(authMessage(e));
            setSending(false);
          },
        );
      return;
    }
    api.signUp(body).then(
      (me) => {
        setMe(me);
        setRole(me.role);
        const next: Href = qr
          ? { pathname: '/scan', params: { code: qr } }
          : me.role === 'athlete' || me.role === 'parent' || me.role === 'teen'
            ? '/onboarding/find-team'
            : firstTab(me.role);
        router.replace(next);
      },
      (e: unknown) => {
        setError(errorMessage(e));
        setSending(false);
      },
    );
  };

  const back = () => {
    setError(null);
    const i = steps.indexOf(step);
    if (i > 0) setStep(steps[i - 1]!);
    else router.back();
  };

  const accountReady =
    firstName.trim() && lastName.trim() && email.includes('@') && password.length >= 12;

  const title = {
    birth: { text: 'When’s your birthday?', accent: 'birthday?' },
    role: { text: 'Who are you?', accent: 'you?' },
    teen: { text: 'Joining as a teammate', accent: 'teammate' },
    account: { text: 'Your account', accent: 'account' },
  }[step];

  const footer =
    step === 'birth' ? (
      <>
        <Button label="Continue" disabled={!isCompleteDate(birthDate)} onPress={afterBirth} />
        <View style={styles.pair}>
          <Button
            label="Under 13?"
            variant="ghost"
            size="sm"
            stretch
            onPress={() => router.replace('/onboarding/under-13')}
          />
          <Button
            label="13 to 17?"
            variant="ghost"
            size="sm"
            stretch
            onPress={() => setTeenHint((v) => !v)}
          />
        </View>
      </>
    ) : step === 'role' ? (
      <Button label="Continue" disabled={!role} onPress={() => setStep('account')} />
    ) : step === 'teen' ? (
      <Button label="Continue" disabled={!parentAgreed} onPress={() => setStep('account')} />
    ) : (
      <Button
        label={sending ? 'Creating…' : 'Create account'}
        disabled={!accountReady || !acceptTerms || sending || (isTeen && !parentAgreed)}
        onPress={submit}
      />
    );

  return (
    <Screen
      flush
      title="Create an account"
      bar={<TopBar back="Back" logo onBack={back} />}
      footer={footer}
    >
      <View style={styles.page}>
        <StepHead label="Create an account" step={steps.indexOf(step) + 1} total={steps.length} />
        <FlowTitle text={title.text} accent={title.accent} />

        {step === 'birth' && (
          <>
            <Col>
              <Text variant="lead" color="secondary">
                We only use it to check your age. It’s never shown to anyone.
              </Text>
            </Col>
            <Col style={styles.below}>
              <Field
                label="Birth date (YYYY-MM-DD)"
                value={birthDate}
                onChangeText={(v) => setBirthDate(formatDateInput(v))}
                placeholder="2005-04-21"
                keyboardType="number-pad"
                autoComplete="birthdate-full"
                maxLength={10}
                right="calendar"
                onSubmitEditing={() => isCompleteDate(birthDate) && afterBirth()}
              />
              {teenHint && (
                <StatusNote icon="info" tone="ink">
                  13 to 17? Put in your birthday and you’ll join as a teammate, with a parent or
                  guardian’s OK.
                </StatusNote>
              )}
            </Col>
          </>
        )}

        {step === 'role' && (
          <Col>
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel="Who are you?"
              style={styles.list}
            >
              {ADULT_ROLES.map((r) => (
                <OptionRow
                  key={r.id}
                  label={r.label}
                  note={r.note}
                  selected={role === r.id}
                  onPress={() => setChosen(r.id)}
                />
              ))}
            </View>
            <View style={styles.below}>
              <Info label="Good to know">
                Coaches join from the invite Team IMPACT emails them. Recruiters sign up on the Team
                IMPACT portal with their work email.
              </Info>
            </View>
          </Col>
        )}

        {step === 'teen' && (
          <>
            <Col>
              <Text variant="lead">
                You’re 13 to 17, so you’ll join as a teammate. Teammates see their team’s feed and
                events. Athletes’ contact details{' '}
                <Text variant="lead" weight="semibold" style={{ color: stage.accent }}>
                  stay hidden
                </Text>
                , and you{' '}
                <Text variant="lead" weight="semibold" style={{ color: stage.accent }}>
                  won’t show up in any search
                </Text>
                .
              </Text>
            </Col>
            <Panel lit style={styles.below}>
              <PanelLabel color={stage.accent}>Teen terms</PanelLabel>
              <CheckRow
                label="A parent or guardian agreed to me joining"
                checked={parentAgreed}
                onToggle={() => setParentAgreed((v) => !v)}
              />
              <Info label="What they agree to">
                A parent or guardian needs to know you’re joining and agree to the Team IMPACT{' '}
                {LEGAL_DOCUMENT_NAMES} with you.
              </Info>
            </Panel>
          </>
        )}

        {step === 'account' && (
          <>
            <Col gap="md">
              <Half>
                <Field
                  label="First name"
                  value={firstName}
                  onChangeText={setFirstName}
                  autoComplete="given-name"
                  style={styles.grow}
                />
                <Field
                  label="Last name"
                  value={lastName}
                  onChangeText={setLastName}
                  autoComplete="family-name"
                  style={styles.grow}
                />
              </Half>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoComplete="email"
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <Field
                label="Password (12 characters or more)"
                value={password}
                onChangeText={setPassword}
                autoComplete="new-password"
                secureTextEntry
              />
            </Col>
            <Panel style={styles.below}>
              <PanelLabel color={stage.accent}>Before you join</PanelLabel>
              <Text weight="semibold" accessibilityRole="text">
                {LEGAL_DOCUMENT_IDS.map((doc) => LEGAL_DOCUMENTS[doc].title).join(' · ')}
              </Text>
              <Text variant="small" weight="medium" color="muted">
                Version {CURRENT_TERMS_VERSION}. They say what you can post, who sees your details,
                and how to report, block or delete your account.
              </Text>
              <CheckRow
                label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
                checked={acceptTerms}
                onToggle={() => setAcceptTerms((v) => !v)}
              />
            </Panel>
          </>
        )}

        {error && (
          <Col>
            <ErrorText>{error}</ErrorText>
          </Col>
        )}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: spacing.md },
  list: { gap: spacing.sm + spacing['2xs'] },
  below: { marginTop: spacing.xs },
  grow: { flex: 1 },
  pair: { flexDirection: 'row', gap: spacing.sm + spacing['2xs'] },
}));
