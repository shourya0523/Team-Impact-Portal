import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  CURRENT_TERMS_VERSION,
  emailDomain,
  isPersonalEmailDomain,
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENT_NAMES,
  LEGAL_DOCUMENTS,
  type RecruiterSignupResult,
} from '@team-impact/contracts';
import { api, ApiRequestError } from '../api';
import { AuthError, authMessage, auth } from '../api/auth';
import { Checkbox } from '../forms';
import { useSession } from '../session';
import { Button, Input, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

type Field = 'email' | 'birthDate' | 'password' | 'acceptTerms';
const FIELDS: readonly string[] = ['email', 'birthDate', 'password', 'acceptTerms'];

/** A refused real sign-up, as an error next to its field where the API names one (docs/auth.md). */
const fieldErrorOf = (e: unknown): { field: Field | null; message: string } => {
  if (e instanceof AuthError) {
    if (e.code === 'PASSWORD_TOO_SHORT' || e.code === 'PASSWORD_TOO_LONG') {
      return { field: 'password', message: authMessage(e) };
    }
    if (e.field && FIELDS.includes(e.field)) return { field: e.field as Field, message: e.message };
  }
  return { field: null, message: authMessage(e) };
};

const messageOf = (e: unknown) => {
  if (e instanceof ApiRequestError) {
    const issues = e.body.error.issues?.map((i) => i.message) ?? [];
    return issues.length ? issues.join(' ') : e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
};

/**
 * "/sign-up": recruiters at partner companies sign up with their work email (PRD §3). The domain
 * names the company, which must be a partner and not suspended. Staff never sign up (the server
 * creates them) and coaches come by invite, so recruiter is the only choice here.
 *
 * On the real API (Better Auth) the account waits for its emailed link: verifying the inbox is
 * what admits them, and the answer is the same whether or not the address already has an
 * account. The API records the terms version it serves with the acceptance (TI-107). On the mock
 * API they wait in `pending` until staff approve them, as before.
 */
export const SignUpPage = () => {
  const { flags } = useSession();
  const mock = flags?.devSignIn === true;
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: Field; message: string } | null>(null);
  const [done, setDone] = useState<RecruiterSignupResult | null>(null);
  /** Real API: the address the verification link went to (or would have). */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const errorFor = (field: Field) => (fieldError?.field === field ? fieldError.message : undefined);

  const personal = email.includes('@') && isPersonalEmailDomain(emailDomain(email));
  const ready =
    firstName.trim() &&
    lastName.trim() &&
    email.includes('@') &&
    !personal &&
    password.length >= 12 &&
    (mock || birthDate) &&
    acceptTerms;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    setFieldError(null);
    if (!mock) {
      auth
        .signUpRecruiter({ firstName, lastName, email: email.trim(), password, birthDate })
        .then(
          () => setSentTo(email.trim()),
          (err: unknown) => {
            const { field, message } = fieldErrorOf(err);
            if (field) setFieldError({ field, message });
            else setError(message);
          },
        )
        .finally(() => setBusy(false));
      return;
    }
    api
      .recruiterSignUp({
        firstName,
        lastName,
        email,
        password,
        acceptTerms: true,
        termsVersion: CURRENT_TERMS_VERSION,
        ...(title.trim() ? { title: title.trim() } : {}),
      })
      .then(setDone, (err: unknown) => setError(messageOf(err)))
      .finally(() => setBusy(false));
  };

  return (
    <SignedOut
      headline="Recruit athletes who show up for their team."
      mark="show up"
      pills={['Published Impact Cards', 'Open to recruiting only']}
      note="For recruiters at Team Impact partner companies. Use your work email: its domain tells us your company."
      label={done ? 'Pending approval' : sentTo ? 'Check your inbox' : 'Create your account'}
    >
      {sentTo ? (
        <>
          <div className="ti-form-body">
            <Pill label="Check your inbox" live />
            <Text as="h2" variant="display" size="md">
              Verify your work email
            </Text>
            <Text color="secondary">
              If {sentTo} can use the portal, a link to verify it is on its way. Open it, then sign
              in. The link works for 24 hours.
            </Text>
          </div>
          <div className="ti-form-foot">
            <Link to="/sign-in" className="ti-link">
              Back to sign in
            </Link>
          </div>
        </>
      ) : done ? (
        <>
          <div className="ti-form-body">
            <Pill label="Pending approval" live />
            <Text as="h2" variant="display" size="md">
              Thanks, you’re in the queue
            </Text>
            <Text color="secondary">
              Team Impact staff check every recruiter at {done.company.name}. We’ll email{' '}
              {done.email} once you’re approved; until then you can’t search athletes.
            </Text>
          </div>
          <div className="ti-form-foot">
            <Link to="/sign-in" className="ti-link">
              Back to sign in
            </Link>
          </div>
        </>
      ) : (
        <>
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
                personal
                  ? 'Personal email addresses can’t be used. Use your work email.'
                  : errorFor('email')
              }
            />
            {mock ? (
              <Input
                label="Job title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoComplete="organization-title"
              />
            ) : (
              <Input
                label="Date of birth (only to check you’re 18 or over)"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                autoComplete="bday"
                required
                error={errorFor('birthDate')}
              />
            )}
            <Input
              label="Password (12 characters or more)"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={12}
              required
              error={errorFor('password')}
            />
            <section aria-label="Legal terms">
              <Text variant="caption" color="secondary">
                Before you request access, read the{' '}
                {LEGAL_DOCUMENT_IDS.map((doc, i) => (
                  <span key={doc}>
                    {i > 0 && (i === LEGAL_DOCUMENT_IDS.length - 1 ? ' and ' : ', ')}
                    <strong>{LEGAL_DOCUMENTS[doc].title}</strong>
                  </span>
                ))}{' '}
                (version {CURRENT_TERMS_VERSION}). They cover how you may use athletes’ contact
                details and identity search, and that every identity search is logged.
              </Text>
            </section>
            <Checkbox
              label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
              checked={acceptTerms}
              onChange={setAcceptTerms}
            />
            {errorFor('acceptTerms') && (
              <Text role="alert" color="attention">
                {errorFor('acceptTerms')}
              </Text>
            )}
            <Button
              type="submit"
              variant="primary"
              label={busy ? 'Sending…' : mock ? 'Request access' : 'Create account'}
              size="lg"
              block
              disabled={!ready || busy}
            />
            {error && (
              <Text role="alert" color="attention">
                {error}
              </Text>
            )}
          </form>
          <div className="ti-form-foot">
            <Text color="secondary">{mock ? 'Already approved?' : 'Already have an account?'}</Text>
            <Link to="/sign-in" className="ti-button ti-button--secondary ti-button--sm">
              Sign in
            </Link>
          </div>
        </>
      )}
    </SignedOut>
  );
};
