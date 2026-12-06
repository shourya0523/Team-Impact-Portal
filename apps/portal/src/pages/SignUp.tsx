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
import { Checkbox } from '../forms';
import { Button, Input, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

const messageOf = (e: unknown) => {
  if (e instanceof ApiRequestError) {
    const issues = e.body.error.issues?.map((i) => i.message) ?? [];
    return issues.length ? issues.join(' ') : e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
};

/**
 * "/sign-up" on the mock API: recruiters at partner companies sign up with their work email. The domain names the
 * company, which must be a partner and not suspended. They wait in `pending`, with no access to
 * athletes, until Team Impact staff approve them. The request names the version of the legal text
 * shown here, which the API stores with the acceptance (TI-107).
 */
export const SignUpPage = () => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RecruiterSignupResult | null>(null);

  const personal = email.includes('@') && isPersonalEmailDomain(emailDomain(email));
  const ready =
    firstName.trim() &&
    lastName.trim() &&
    email.includes('@') &&
    !personal &&
    password.length >= 12 &&
    acceptTerms;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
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
      label={done ? 'Pending approval' : 'Create your account'}
    >
      {done ? (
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
                  : undefined
              }
            />
            <Input
              label="Job title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="organization-title"
            />
            <Input
              label="Password (12 characters or more)"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={12}
              required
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
            <Button
              type="submit"
              variant="primary"
              label={busy ? 'Sending…' : 'Request access'}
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
            <Text color="secondary">Already approved?</Text>
            <Link to="/sign-in" className="ti-button ti-button--secondary ti-button--sm">
              Sign in
            </Link>
          </div>
        </>
      )}
    </SignedOut>
  );
};
