import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import {
  CURRENT_TERMS_VERSION,
  emailDomain,
  isPersonalEmailDomain,
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENT_NAMES,
  LEGAL_DOCUMENTS,
  type Me,
} from '@team-impact/contracts';
import { api } from '../api';
import {
  maskEmail,
  ResendWait,
  type SecondStep,
  sendEmailCode,
  signUpRecruiter,
  type SignUpRefusal,
} from '../api/auth';
import { Checkbox } from '../forms';
import { type CodeKind, DEMO_PATH, homeFor, isPortalRole, useSession } from '../session';
import { Button, Input, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

/**
 * Real email-and-password screens (the real API, `flags.devSignIn` off; docs/auth.md). Staff
 * accounts are made by the server, so the only sign-up here is a recruiter's. The emailed links
 * land on their own pages (ForgotPassword, ResetPassword, Verified).
 */

const Shell = ({ label, children }: { label: string; children: ReactNode }) => (
  <SignedOut
    headline="Find athletes who show up for their team."
    mark="show up"
    pills={['Published Impact Cards', 'Open to recruiting only']}
    note="For recruiters at partner companies and for Team Impact staff. Athletes, families and coaches use the app."
    label={label}
  >
    {children}
  </SignedOut>
);

/**
 * A failed call's words for the form: a thrown `TypeError` is fetch failing to reach the API at all,
 * which says nothing useful on its own.
 */
export const offlineMessage = (e: unknown) =>
  e instanceof TypeError || !(e instanceof Error)
    ? 'Can’t reach Team Impact right now. Check your connection and try again.'
    : e.message || 'Something went wrong. Try again in a moment.';

/** Runs `action`, keeping `busy` and `error` in step. */
export const useAction = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(offlineMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

export const ErrorLine = ({ error }: { error: string | null }) =>
  error ? (
    <Text role="alert" color="attention">
      {error}
    </Text>
  ) : null;

export const PasswordSignIn = () => {
  const { me, flags, signInWithPassword } = useSession();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [steps, setSteps] = useState<SecondStep[] | null>(null);
  const { busy, error, run } = useAction();

  if (me && isPortalRole(me.role)) return <Navigate to={homeFor(me.role)} replace />;

  const signedIn = (who: Me) => navigate(from ?? homeFor(who.role), { replace: true });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      // On staging (`flags.demo`) the same form takes demo logins: one that matches opens the
      // persona picker. Anything else (no match, too many tries) goes on to normal sign-in, so the
      // team's accounts work as before. Demo logins live in a secret, not the database.
      if (flags?.demo) {
        const isDemoLogin = await api.demoSignIn({ email: email.trim(), password }).then(
          () => true,
          () => false,
        );
        if (isDemoLogin) {
          navigate(DEMO_PATH, { replace: true });
          return;
        }
      }
      try {
        const result = await signInWithPassword(email.trim(), password);
        if ('steps' in result) {
          setPassword('');
          setSteps(result.steps);
        } else signedIn(result);
      } catch (e) {
        // A refused sign-in clears the password, so the next try starts clean.
        setPassword('');
        throw e;
      }
    });
  };

  if (steps) {
    return (
      <SignInCode
        email={email.trim()}
        steps={steps}
        onSignedIn={signedIn}
        onStartOver={() => setSteps(null)}
      />
    );
  }

  return (
    <Shell label="Sign in">
      <form onSubmit={submit} className="ti-form-body" noValidate>
        <Text as="h2" variant="display" size="md">
          Sign in
        </Text>
        <Input
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          required
        />
        <Input
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          label={busy ? 'Signing in…' : 'Sign in'}
          disabled={busy || !email || !password}
        />
        <ErrorLine error={error} />
      </form>
      <div className="ti-form-foot">
        <Link to="/forgot-password" className="ti-link">
          Forgot your password?
        </Link>
        <Text color="secondary">Recruiter at a partner company?</Text>
        <Link to="/sign-up" className="ti-button ti-button--secondary ti-button--sm">
          Create an account
        </Link>
      </div>
    </Shell>
  );
};

/** Seconds until Resend works again, counting down once a second. */
const useCountdown = () => {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, setLeft] as const;
};

/** The API's wait between codes (two-factor.ts `RESEND_AFTER_SECONDS`). */
const RESEND_SECONDS = 30;

const CODE_COPY: Record<CodeKind, { title: string; label: string }> = {
  email: { title: 'Check your email', label: '6-digit code' },
  app: { title: 'Enter your app’s code', label: '6-digit code' },
  backup: { title: 'Use a backup code', label: 'Backup code' },
};

/**
 * Sign-in's second step (every recruiter): a code emailed to the account's own address, sent as
 * soon as this opens; or, for someone who set one up, their authenticator app's code or a backup
 * code. The password step left a short-lived challenge (10 minutes); no session exists until a
 * code checks out. Resend waits as long as the API does between codes.
 */
export const SignInCode = ({
  email,
  steps,
  onSignedIn,
  onStartOver,
}: {
  email: string;
  steps: SecondStep[];
  onSignedIn: (me: Me) => void;
  onStartOver: () => void;
}) => {
  const { signInWithCode } = useSession();
  const hasApp = steps.includes('totp');
  const [kind, setKind] = useState<CodeKind>(steps.includes('otp') ? 'email' : 'app');
  const [code, setCode] = useState('');
  const [wait, setWait] = useCountdown();
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const sending = useAction();

  const send = () =>
    sending.run(async () => {
      try {
        await sendEmailCode();
        setSent(true);
        setWait(RESEND_SECONDS);
      } catch (e) {
        if (e instanceof ResendWait) {
          setSent(true);
          setWait(e.seconds);
          return;
        }
        throw e;
      }
    });

  // The first code goes out at once, once (React's development double-run included).
  const asked = useRef(false);
  useEffect(() => {
    if (kind !== 'email' || asked.current) return;
    asked.current = true;
    void send();
  }, [kind]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => onSignedIn(await signInWithCode(code, kind)));
  };

  const switchTo = (next: CodeKind) => {
    setKind(next);
    setCode('');
  };

  const copy = CODE_COPY[kind];
  return (
    <Shell label="Enter your code">
      <form onSubmit={submit} className="ti-form-body">
        <Text as="h2" variant="display" size="md">
          {copy.title}
        </Text>
        <Text color="secondary">
          {kind === 'email'
            ? sent
              ? `We emailed a code to ${maskEmail(email)}. It works for 10 minutes.`
              : `Sending a code to ${maskEmail(email)}…`
            : kind === 'app'
              ? 'Open your authenticator app and type the 6-digit code for Team Impact.'
              : 'Type one of the backup codes you saved when you set up your authenticator app. Each works once.'}
        </Text>
        <Input
          key={kind}
          label={copy.label}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          inputMode={kind === 'backup' ? 'text' : 'numeric'}
          autoComplete="one-time-code"
          autoFocus
          required
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          label={busy ? 'Checking…' : 'Sign in'}
          disabled={busy || !code.trim()}
        />
        <ErrorLine error={error ?? sending.error} />
        {kind === 'email' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            label={wait > 0 ? `Resend code in ${wait}s` : sending.busy ? 'Sending…' : 'Resend code'}
            disabled={wait > 0 || sending.busy}
            onClick={() => void send()}
          />
        )}
      </form>
      <div className="ti-form-foot">
        {hasApp && kind === 'email' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            label="Use your authenticator app instead"
            onClick={() => switchTo('app')}
          />
        )}
        {hasApp && kind === 'app' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            label="Use a backup code instead"
            onClick={() => switchTo('backup')}
          />
        )}
        {kind !== 'email' && steps.includes('otp') && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            label="Email me a code instead"
            onClick={() => switchTo('email')}
          />
        )}
        <Button type="button" size="sm" label="Start over" onClick={onStartOver} />
      </div>
    </Shell>
  );
};

/**
 * "/sign-up" (real auth): recruiters at partner companies. The work email's domain must belong to
 * a company staff registered. No birth date is asked: recruiters are adults by role, like coaches
 * and staff. The API's refusals show next to their field. Nobody is signed in until the emailed
 * link is opened (`/verified`).
 */
export const RecruiterSignUpPage = () => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [refusal, setRefusal] = useState<SignUpRefusal | null>(null);
  const [created, setCreated] = useState(false);
  const { busy, error, run } = useAction();

  const personal = email.includes('@') && isPersonalEmailDomain(emailDomain(email));
  const ready =
    firstName.trim() &&
    lastName.trim() &&
    email.includes('@') &&
    !personal &&
    password.length >= 12 &&
    acceptTerms;
  const at = (field: string) => (refusal?.field === field ? refusal.message : undefined);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setRefusal(null);
    void run(async () => {
      const refused = await signUpRecruiter({
        email: email.trim(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      if (!refused) {
        setCreated(true);
        return;
      }
      // A refusal naming an input shows there; any other is a message under the button.
      if (refused.field) setRefusal(refused);
      else throw new Error(refused.message);
    });
  };

  if (created) {
    return (
      <Shell label="Check your email">
        <div className="ti-form-body">
          <Pill label="Check your inbox" live />
          <Text as="h2" variant="display" size="md">
            Verify your work email
          </Text>
          <Text color="secondary">
            If {email.trim()} can use the portal, a link to verify it is on its way. Open it, then
            sign in. The link works for 24 hours.
          </Text>
        </div>
        <div className="ti-form-foot">
          <Link to="/sign-in" className="ti-link">
            Back to sign in
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell label="Create your account">
      <form onSubmit={submit} className="ti-form-body">
        <div className="ti-row ti-row--nowrap">
          <Text as="h2" variant="display" size="md" className="ti-grow">
            Create your account
          </Text>
          <Pill label="Recruiters" />
        </div>
        <div className="ti-row ti-row--nowrap">
          <div className="ti-grow">
            <Input
              label="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              autoComplete="given-name"
              required
            />
          </div>
          <div className="ti-grow">
            <Input
              label="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              autoComplete="family-name"
              required
            />
          </div>
        </div>
        <Input
          label="Work email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
          error={
            at('email') ??
            (personal ? 'Personal email addresses can’t be used. Use your work email.' : undefined)
          }
        />
        <Input
          label="Password (12 characters or more)"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
          error={at('password')}
        />
        <section aria-label="Legal terms">
          <Text variant="caption" color="secondary">
            Before you sign up, read the{' '}
            {LEGAL_DOCUMENT_IDS.map((doc, i) => (
              <span key={doc}>
                {i > 0 && (i === LEGAL_DOCUMENT_IDS.length - 1 ? ' and ' : ', ')}
                <strong>{LEGAL_DOCUMENTS[doc].title}</strong>
              </span>
            ))}{' '}
            (version {CURRENT_TERMS_VERSION}). They cover how you may use athletes’ contact details
            and identity search, and that every identity search is logged.
          </Text>
        </section>
        <Checkbox
          label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
          checked={acceptTerms}
          onChange={setAcceptTerms}
        />
        {at('acceptTerms') && (
          <Text role="alert" color="attention">
            {at('acceptTerms')}
          </Text>
        )}
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          label={busy ? 'Creating…' : 'Create account'}
          disabled={!ready || busy}
        />
        <ErrorLine error={error} />
      </form>
      <div className="ti-form-foot">
        <Text color="secondary">Already have an account?</Text>
        <Link to="/sign-in" className="ti-button ti-button--secondary ti-button--sm">
          Sign in
        </Link>
      </div>
    </Shell>
  );
};
