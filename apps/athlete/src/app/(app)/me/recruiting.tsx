import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { ContactSharing, MySettings, UpdateMySettingsRequest } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api, ApiRequestError } from '@/api';
import { GhostCard } from '@/components/card-stage';
import { SectionTitle } from '@/components/stage';
import { SwitchRow } from '@/components/SwitchRow';
import { Async, ErrorText, Gutter, Info, Screen, SectionLabel } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { Button, Input, makeStyles, Text } from '@/ui';

const CHANNELS: { key: keyof ContactSharing; label: string }[] = [
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'linkedin', label: 'LinkedIn' },
];

function Sharing({
  value,
  onChange,
}: {
  value: ContactSharing;
  onChange: (patch: Partial<ContactSharing>) => void;
}) {
  return (
    <View>
      {CHANNELS.map((c) => (
        <SwitchRow
          key={c.key}
          bleed
          label={c.label}
          value={value[c.key]}
          onChange={(on) => onChange({ [c.key]: on })}
        />
      ))}
    </View>
  );
}

function ContactForm({
  contact,
  onSave,
}: {
  contact: NonNullable<MySettings['contact']>;
  onSave: (body: UpdateMySettingsRequest) => Promise<unknown>;
}) {
  const [email, setEmail] = useState(contact.email ?? '');
  const [phone, setPhone] = useState(contact.phone ?? '');
  const [linkedin, setLinkedin] = useState(contact.linkedinUrl ?? '');
  const [saved, setSaved] = useState(false);
  const save = () =>
    onSave({
      contact: {
        email: email.trim() || null,
        phone: phone.trim() || null,
        linkedinUrl: linkedin.trim() || null,
      },
    }).then(() => setSaved(true));
  return (
    <Gutter gap="snug">
      <Input
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
      />
      <Input label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Input
        label="LinkedIn"
        value={linkedin}
        onChangeText={setLinkedin}
        autoCapitalize="none"
        placeholder="linkedin.com/in/you"
      />
      <Button label={saved ? 'Saved' : 'Save details'} variant="secondary" onPress={save} />
    </Gutter>
  );
}

/** Before the first card (mock-up HfRecruitingNoCard): the ghost card and why it comes first. */
function NoCard() {
  const mine = useApi(() => api.myCard());
  return (
    <>
      <GhostCard
        season={mine.state.status === 'ready' ? mine.state.data.currentSeason : undefined}
      />
      <SectionTitle title="Your Impact Card comes first" accent="first" />
      <Gutter>
        <Info label="Why build a card first">
          Families and recruiters reach you through the details on your card. Build it, then choose
          who sees what here.
        </Info>
      </Gutter>
    </>
  );
}

/** The details and sharing settings only exist once there is a card to share. */
type WithCard = MySettings & {
  [K in 'contact' | 'familiesSee' | 'recruitersSee']: NonNullable<MySettings[K]>;
};
const hasCard = (s: MySettings): s is WithCard => !!(s.contact && s.familiesSee && s.recruitersSee);

/**
 * "/me/recruiting": which details families on the team see, which recruiters see, and the
 * open-to-recruiting switch (PRD A2, A5; mock-ups HfRecruiting, HfRecruitingNoCard). Athletes
 * only; the API refuses everyone else.
 */
export default function Recruiting() {
  const styles = useStyles();
  const { state } = useApi(() => api.settings());
  const [override, setOverride] = useState<MySettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const update = (body: UpdateMySettingsRequest) =>
    api.updateSettings(body).then(
      (s) => {
        setError(null);
        setOverride(s);
      },
      (e: Error) =>
        setError(
          e instanceof ApiRequestError && e.body.error.issues?.[0]
            ? e.body.error.issues[0].message
            : e.message,
        ),
    );

  return (
    <Screen
      back="Me"
      eyebrow="Me"
      title="Contacts and recruiting"
      accent="recruiting"
      // Before the first card the screen is one step of a flow: its action is pinned, no tab bar.
      footer={
        state.status === 'ready' && !hasCard(override ?? state.data) ? (
          <Button label="Build my card" onPress={() => router.push('/card')} />
        ) : undefined
      }
    >
      <Async state={state}>
        {(loaded) => {
          const s = override ?? loaded;
          if (!hasCard(s)) return <NoCard />;
          return (
            <>
              <Gutter>
                <Info label="No messaging in the app">
                  People reach you through the details you share. Teen teammates never see them.
                </Info>
              </Gutter>

              <SectionLabel>Your details</SectionLabel>
              <ContactForm contact={s.contact} onSave={update} />

              <View style={styles.group}>
                <SectionLabel>Families on your team see</SectionLabel>
                <Sharing value={s.familiesSee} onChange={(p) => update({ familiesSee: p })} />
              </View>

              <View style={styles.group}>
                <SectionLabel>Recruiting</SectionLabel>
                <SwitchRow
                  bleed
                  label="Open to recruiting"
                  detail={
                    s.openToRecruiting.reason ??
                    (s.openToRecruiting.on
                      ? 'Partner recruiters can find your published card.'
                      : 'Off: you don’t appear on the employer portal at all.')
                  }
                  value={s.openToRecruiting.on}
                  disabled={!s.openToRecruiting.allowed && !s.openToRecruiting.on}
                  onChange={(on) => update({ openToRecruiting: on })}
                />
              </View>

              <View style={styles.group}>
                <SectionLabel>Recruiters see</SectionLabel>
                <Gutter>
                  <Text variant="small" color="secondary">
                    Only while you’re open to recruiting.
                  </Text>
                </Gutter>
                <Sharing value={s.recruitersSee} onChange={(p) => update({ recruitersSee: p })} />
              </View>

              <Gutter>
                {error && <ErrorText>{error}</ErrorText>}
                <Button
                  label="Privacy and search"
                  variant="secondary"
                  onPress={() => router.push('/me/privacy')}
                />
              </Gutter>
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: spacing.snug, marginTop: spacing.sm },
}));
