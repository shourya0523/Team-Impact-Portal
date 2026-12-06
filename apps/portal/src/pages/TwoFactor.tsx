import { useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  maskEmail,
  removeAuthenticator,
  secretOf,
  startTwoFactorSetUp,
  type TwoFactorSetUp,
  verifyAuthenticatorCode,
} from '../api/auth';
import { Checkbox } from '../forms';
import { useSession } from '../session';
import {
  Button,
  Card,
  Confirm,
  InfoPill,
  Input,
  PageHeader,
  Pill,
  SectionTitle,
  Text,
} from '../ui';
import { ErrorLine, useAction } from './RealAuth';
import { SignedOut } from './SignedOut';

/**
 * A QR code as an SVG, one square per dark module, with the four-module quiet zone scanners
 * need. Colours come from ui.css (`.ti-qr`).
 */
export const QrCode = ({ value, label }: { value: string; label: string }) => {
  const path = useMemo(() => {
    const { size, data } = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules;
    let d = '';
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (data[row * size + col]) d += `M${col + 4} ${row + 4}h1v1h-1z`;
      }
    }
    return { d, extent: size + 8 };
  }, [value]);
  return (
    <div className="ti-qr">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${path.extent} ${path.extent}`}
        shapeRendering="crispEdges"
      >
        <path d={path.d} />
      </svg>
    </div>
  );
};

type Step =
  | { at: 'idle' }
  | { at: 'password' }
  | { at: 'scan'; setUp: TwoFactorSetUp }
  | { at: 'codes'; codes: string[] };

/**
 * The optional authenticator app. Every recruiter sign-in already asks for an emailed code; an
 * app adds a second way that doesn't depend on the inbox, with backup codes for a lost phone.
 * Setting up: password again, scan the QR code (or type the key), confirm a code, then the backup
 * codes, shown this once. Removing (password again, in the shared Confirm panel) goes back to
 * emailed codes.
 */
export const AuthenticatorSection = () => {
  const { me, refreshMe } = useSession();
  const [step, setStep] = useState<Step>({ at: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();
  const remove = useAction();
  if (!me) return null;
  const on = me.authenticatorEnabled;

  const start = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const setUp = await startTwoFactorSetUp(password);
      setPassword('');
      setStep({ at: 'scan', setUp });
    });
  };

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    if (step.at !== 'scan') return;
    void run(async () => {
      await verifyAuthenticatorCode(code);
      setCode('');
      setStep({ at: 'codes', codes: step.setUp.backupCodes });
    });
  };

  // The codes stay on screen until they say they saved them; only then is /me read again.
  const finish = () =>
    void run(async () => {
      await refreshMe();
      setSaved(false);
      setStep({ at: 'idle' });
    });

  const cancelRemove = () => {
    setRemoving(false);
    setPassword('');
  };

  const confirmRemove = () =>
    void remove.run(async () => {
      await removeAuthenticator(password);
      await refreshMe();
      cancelRemove();
    });

  return (
    <Card className="ti-stack" role="region" aria-label="Authenticator app">
      <div className="ti-row ti-row--nowrap">
        <Text as="h3" weight="semibold" className="ti-grow">
          Authenticator app
        </Text>
        <Pill label={on ? 'On' : 'Optional'} tone={on ? 'act' : 'neutral'} />
      </div>

      {step.at === 'idle' && (
        <>
          <Text color="secondary">
            {on
              ? 'Sign-in can take a code from your app or a backup code, as well as an emailed code.'
              : 'Use a code from an app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password, instead of waiting for an email. You also get backup codes.'}
          </Text>
          <div className="ti-row">
            {on ? (
              <Button
                label="Remove authenticator app"
                variant="ghost"
                onClick={() => setRemoving(true)}
              />
            ) : (
              <Button
                label="Set up authenticator app"
                onClick={() => setStep({ at: 'password' })}
              />
            )}
          </div>
        </>
      )}

      {step.at === 'password' && (
        <form onSubmit={start} className="ti-stack">
          <Text color="secondary">Confirm your password to begin.</Text>
          <Input
            label="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <div className="ti-row">
            <Button
              type="submit"
              variant="primary"
              label={busy ? 'Checking…' : 'Continue'}
              disabled={busy || !password}
            />
            <Button
              type="button"
              variant="ghost"
              label="Cancel"
              onClick={() => {
                setPassword('');
                setStep({ at: 'idle' });
              }}
            />
          </div>
          <ErrorLine error={error} />
        </form>
      )}

      {step.at === 'scan' && (
        <form onSubmit={confirm} className="ti-stack">
          <Text as="h4" weight="semibold">
            Scan this code
          </Text>
          <Text color="secondary">
            In your authenticator app, add an account and scan the code. Then type the 6-digit code
            it shows.
          </Text>
          <QrCode value={step.setUp.totpURI} label={`QR code for ${me.email}`} />
          <div className="ti-stack ti-stack--tight">
            <Text variant="caption" color="muted">
              Can’t scan it? Enter this key instead:
            </Text>
            <Text className="ti-code" aria-label="Setup key">
              {secretOf(step.setUp.totpURI)}
            </Text>
          </div>
          <Input
            label="6-digit code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            required
          />
          <div className="ti-row">
            <Button
              type="submit"
              variant="primary"
              label={busy ? 'Checking…' : 'Turn on authenticator app'}
              disabled={busy || code.replace(/\s/g, '').length < 6}
            />
            <Button
              type="button"
              variant="ghost"
              label="Cancel"
              onClick={() => {
                setCode('');
                setStep({ at: 'idle' });
              }}
            />
          </div>
          <ErrorLine error={error} />
        </form>
      )}

      {step.at === 'codes' && (
        <div className="ti-stack">
          <div className="ti-row ti-row--nowrap">
            <Text as="h4" weight="semibold" className="ti-grow">
              Save your backup codes
            </Text>
            <Pill label="Shown once" tone="attention" />
          </div>
          <Text color="secondary">
            If you lose your phone, each of these signs you in once instead of an app code. Keep
            them somewhere safe, like a password manager. You won’t see them again.
          </Text>
          <ul className="ti-code-list" aria-label="Backup codes">
            {step.codes.map((c) => (
              <li key={c}>
                <Text as="span" className="ti-code">
                  {c}
                </Text>
              </li>
            ))}
          </ul>
          <Checkbox label="I’ve saved my backup codes" checked={saved} onChange={setSaved} />
          <div className="ti-row">
            <Button variant="primary" label="Done" disabled={!saved || busy} onClick={finish} />
          </div>
          <ErrorLine error={error} />
        </div>
      )}

      <Confirm
        open={removing}
        title="Remove your authenticator app?"
        effects={[
          { tone: 'lose', text: 'Your app’s codes and your backup codes stop working.' },
          {
            tone: 'keep',
            text: `Sign-in still asks for a code, emailed to ${maskEmail(me.email)}.`,
          },
          { tone: 'note', text: 'You can set an app up again at any time.' },
        ]}
        confirmLabel={remove.busy ? 'Removing…' : 'Remove app'}
        busy={remove.busy || !password}
        error={remove.error}
        onConfirm={confirmRemove}
        onCancel={cancelRemove}
      >
        <Input
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </Confirm>
    </Card>
  );
};

/**
 * "/account" (recruiters): how they sign in. The emailed code is always on and can't be turned
 * off; the authenticator app is optional.
 */
export const AccountPage = () => {
  const { me, flags } = useSession();
  if (!me) return null;
  return (
    <>
      <PageHeader
        title="Account"
        info={
          <InfoPill label="Why a code">
            Recruiter accounts open on a verified partner email without a staff review, so every
            sign-in asks for a second step as well as your password.
          </InfoPill>
        }
      />
      <div className="ti-stack">
        <SectionTitle>Sign-in</SectionTitle>
        <Card className="ti-stack" role="region" aria-label="Emailed code">
          <div className="ti-row ti-row--nowrap">
            <Text as="h3" weight="semibold" className="ti-grow">
              Emailed code
            </Text>
            <Pill label="Always on" tone="act" />
          </div>
          <Text color="secondary">
            After your password, we email a 6-digit code to {me.email}. Anyone who can read that
            inbox can also reset your password, so keep it secure, or add an authenticator app.
          </Text>
        </Card>
        {flags && !flags.devSignIn ? (
          <AuthenticatorSection />
        ) : (
          <Text color="muted">The authenticator app is set up with real sign-in only.</Text>
        )}
      </div>
    </>
  );
};

/**
 * In place of every signed-in page for a recruiter found with two-factor sign-in off. Recruiters
 * always have it, so this is a safety net: the API refuses everything but `/me` too.
 */
export const TwoFactorOffPage = () => {
  const { signOut } = useSession();
  return (
    <SignedOut
      headline="Lock your account with a second step"
      mark="second step"
      pills={['Emailed code', 'Authenticator app']}
      note="Recruiters see athletes’ contact details, so every sign-in asks for a code as well as your password."
      label="Two-factor sign-in is off"
    >
      <div className="ti-form-body">
        <Text as="h2" variant="display" size="md">
          Two-factor sign-in is off
        </Text>
        <Text color="secondary">
          Recruiter accounts can’t be used without it. Contact appdev@teamimpact.org to turn it back
          on.
        </Text>
      </div>
      <div className="ti-form-foot">
        <span />
        <Button type="button" label="Sign out" size="sm" onClick={() => void signOut()} />
      </div>
    </SignedOut>
  );
};
