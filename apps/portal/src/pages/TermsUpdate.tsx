import { useState, type FormEvent } from 'react';
import {
  CURRENT_TERMS_VERSION,
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENT_NAMES,
  LEGAL_DOCUMENTS,
} from '@team-impact/contracts';
import { ApiRequestError } from '../api';
import { useSession } from '../session';
import { Checkbox } from '../forms';
import { Button, Pill, Text } from '../ui';
import { SignedOut } from './SignedOut';

const messageOf = (e: unknown) => {
  if (e instanceof ApiRequestError) {
    const issues = e.body.error.issues?.map((i) => i.message) ?? [];
    return issues.length ? issues.join(' ') : e.message;
  }
  return e instanceof Error ? e.message : 'Something went wrong';
};

/**
 * Shown in place of every signed-in page when the Terms, Privacy Policy or Acceptable Use Policy
 * changed since this account last agreed (TI-107). Accepting records the new version, like
 * sign-up; signing out is the only other way on.
 */
export const TermsUpdatePage = () => {
  const { acceptTerms, signOut } = useSession();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!agreed) return;
    setBusy(true);
    setError(null);
    acceptTerms()
      .catch((err: unknown) => setError(messageOf(err)))
      .finally(() => setBusy(false));
  };

  return (
    <SignedOut
      headline="Our terms have changed"
      mark="changed"
      note="Accepting records the new version, like sign-up. Signing out is the only other way on."
      label="Our terms have changed"
    >
      <form onSubmit={submit} className="ti-form-body">
        <Pill label="Before you carry on" tone="attention" />
        <section aria-label="Legal terms">
          <Text color="secondary">
            We’ve updated the{' '}
            {LEGAL_DOCUMENT_IDS.map((doc, i) => (
              <span key={doc}>
                {i > 0 && (i === LEGAL_DOCUMENT_IDS.length - 1 ? ' and ' : ', ')}
                <strong>{LEGAL_DOCUMENTS[doc].title}</strong>
              </span>
            ))}{' '}
            (version {CURRENT_TERMS_VERSION}). Please read them and agree to keep using the portal.
          </Text>
        </section>
        <Checkbox
          label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
          checked={agreed}
          onChange={setAgreed}
        />
        <Button
          type="submit"
          variant="primary"
          label={busy ? 'Saving…' : 'Agree and continue'}
          size="lg"
          block
          disabled={!agreed || busy}
        />
        {error && (
          <Text role="alert" color="attention">
            {error}
          </Text>
        )}
      </form>
      <div className="ti-form-foot">
        <span />
        <Button type="button" label="Sign out" size="sm" onClick={() => void signOut()} />
      </div>
    </SignedOut>
  );
};
