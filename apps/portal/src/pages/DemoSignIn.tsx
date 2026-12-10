import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router';
import type { DemoPersonasResponse } from '@team-impact/contracts';
import { api, ApiRequestError } from '../api';
import { homeFor, isPortalRole, leaveFor, useSession } from '../session';
import { Button, InfoPill, Input, Text } from '../ui';
import { ErrorLine, useAction } from './RealAuth';
import { SignedOut } from './SignedOut';

const Shell = ({ label, children }: { label: string; children: ReactNode }) => (
  <SignedOut
    headline="See Team Impact from every side."
    mark="every side"
    pills={['Sample data', 'Pick who you are']}
    note="A demo with sample people, teams and communities. Nothing you do here reaches anyone real."
    label={label}
  >
    {children}
  </SignedOut>
);

/**
 * "/demo" on staging (`flags.demo`, docs/deploy-demo.md): the demo login, then the
 * persona picker. Recruiters and staff land in the portal; everyone else in the athlete app.
 */
export const DemoSignInPage = () => {
  const { me, flags } = useSession();
  // undefined while asking whether the demo login is already signed in.
  const [personas, setPersonas] = useState<DemoPersonasResponse | null>();

  useEffect(() => {
    api.demoPersonas().then(setPersonas, () => setPersonas(null));
  }, []);

  // Only where the API has demo logins (staging).
  if (flags && !flags.demo) return <Navigate to="/sign-in" replace />;
  if (me && isPortalRole(me.role)) return <Navigate to={homeFor(me.role)} replace />;
  if (personas === undefined) return null;
  if (!personas) return <DemoLogin onSignedIn={setPersonas} />;
  return <PersonaPicker list={personas} />;
};

const DemoLogin = ({ onSignedIn }: { onSignedIn: (list: DemoPersonasResponse) => void }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try {
        await api.demoSignIn({ email: email.trim(), password });
      } catch (e) {
        setPassword('');
        throw e;
      }
      onSignedIn(await api.demoPersonas());
    });
  };

  return (
    <Shell label="Demo sign-in">
      <form onSubmit={submit} className="ti-form-body" noValidate>
        <Text as="h2" variant="display" size="md">
          Sign in to the demo
        </Text>
        <InfoPill label="Your demo login">
          Use the email and password Team Impact sent you. It isn’t a Team Impact account: it opens
          the demo, where you pick a sample person to be.
        </InfoPill>
        <Input
          label="Email"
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
    </Shell>
  );
};

const PersonaPicker = ({ list }: { list: DemoPersonasResponse }) => {
  const { signInAsPersona, endDemo } = useSession();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();

  const choose = (id: string) =>
    run(async () => {
      try {
        const signedIn = await signInAsPersona(id);
        if (signedIn === 'app') leaveFor.athleteApp();
        else navigate(homeFor(signedIn.role), { replace: true });
      } catch (e) {
        // The demo login ran out (8 hours): back to its form.
        if (e instanceof ApiRequestError && e.status === 401) window.location.reload();
        throw e;
      }
    });

  return (
    <Shell label="Pick a persona">
      <div className="ti-form-body">
        <Text as="h2" variant="display" size="md">
          Who do you want to be?
        </Text>
        <InfoPill label={`Demo · ${list.login}`}>
          These are sample people on our staging server, shared with everyone who has a demo login
          and with our own team. Their email addresses can’t receive mail.
        </InfoPill>
        {list.personas.map((p) => (
          <button
            key={p.id}
            type="button"
            className="ti-choice ti-glass"
            disabled={busy}
            onClick={() => void choose(p.id)}
          >
            <Text as="span" variant="title">
              {p.name}
            </Text>
            <Text as="span">{p.who}</Text>
            <Text as="span" variant="caption" color="muted">
              {p.detail}
            </Text>
          </button>
        ))}
        <ErrorLine error={error} />
      </div>
      <div className="ti-form-foot">
        <Button
          variant="ghost"
          size="sm"
          label="End demo"
          onClick={() => void endDemo().then(() => window.location.reload())}
        />
      </div>
    </Shell>
  );
};
