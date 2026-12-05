import { useMemo, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  secretOf,
  startTwoFactorSetUp,
  type TwoFactorSetUp,
  verifyAuthenticatorCode,
} from '../api/auth';
import { Checkbox } from '../forms';
import { useSession } from '../session';
import { Button, InfoPill, Input, Pill, Text } from '../ui';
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
  { at: 'password' } | { at: 'scan'; setUp: TwoFactorSetUp } | { at: 'codes'; codes: string[] };

/**
 * Shown in place of every signed-in page while a recruiter hasn't set up two-factor sign-in: the
 * API refuses everything else until they do (403 `two_factor_required`). Password again, then
 * scan the QR code (or type the key) into an authenticator app and confirm a code, then the backup
 * codes, shown this once. Signing out is the only other way on.
 */
export const TwoFactorSetUpPage = () => {
  const { me, refreshMe, signOut } = useSession();
  const [step, setStep] = useState<Step>({ at: 'password' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();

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
      setStep({ at: 'codes', codes: step.setUp.backupCodes });
    });
  };

  // Only now does the portal open: the codes stay on screen until they say they saved them.
  const finish = () => void run(refreshMe);

  return (
    <SignedOut
      headline="Lock your account with a second step"
      mark="second step"
      pills={['Authenticator app', 'Backup codes']}
      note="Recruiters see athletes’ contact details, so every sign-in asks for a code from your phone as well as your password."
      label="Set up two-factor sign-in"
    >
      {step.at === 'password' && (
        <form onSubmit={start} className="ti-form-body">
          <div className="ti-row ti-row--nowrap">
            <Text as="h2" variant="display" size="md" className="ti-grow">
              Set up two-factor sign-in
            </Text>
            <InfoPill label="Why">
              Recruiter accounts are admitted on a verified partner email, without a staff review,
              so a second step at sign-in is required before the portal opens.
            </InfoPill>
          </div>
          <Text color="secondary">
            You’ll need an authenticator app on your phone, such as Google Authenticator, Microsoft
            Authenticator or 1Password. Confirm your password to begin.
          </Text>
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
            label={busy ? 'Checking…' : 'Continue'}
            disabled={busy || !password}
          />
          <ErrorLine error={error} />
        </form>
      )}

      {step.at === 'scan' && (
        <form onSubmit={confirm} className="ti-form-body">
          <Text as="h2" variant="display" size="md">
            Scan this code
          </Text>
          <Text color="secondary">
            In your authenticator app, add an account and scan the code. Then type the 6-digit code
            it shows.
          </Text>
          <QrCode value={step.setUp.totpURI} label={`QR code for ${me?.email ?? 'your account'}`} />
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
          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            label={busy ? 'Checking…' : 'Turn on two-factor sign-in'}
            disabled={busy || code.replace(/\s/g, '').length < 6}
          />
          <ErrorLine error={error} />
        </form>
      )}

      {step.at === 'codes' && (
        <div className="ti-form-body">
          <div className="ti-row ti-row--nowrap">
            <Text as="h2" variant="display" size="md" className="ti-grow">
              Save your backup codes
            </Text>
            <Pill label="Shown once" tone="attention" />
          </div>
          <Text color="secondary">
            If you lose your phone, each of these signs you in once instead of a code. Keep them
            somewhere safe, like a password manager. You won’t see them again.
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
          <Button
            variant="primary"
            size="lg"
            block
            label="Continue to the portal"
            disabled={!saved || busy}
            onClick={finish}
          />
          <ErrorLine error={error} />
        </div>
      )}

      <div className="ti-form-foot">
        <span />
        <Button type="button" label="Sign out" size="sm" onClick={() => void signOut()} />
      </div>
    </SignedOut>
  );
};
