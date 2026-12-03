import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { MySettings } from '@team-impact/contracts';
import { spacing } from '@team-impact/ui-tokens';
import { api, ApiRequestError } from '@/api';
import { PageTitle, SectionTitle, TopBar } from '@/components/me/parts';
import { SwitchRow } from '@/components/SwitchRow';
import { Async, ErrorText, Gutter, Info, Screen } from '@/components/ui';
import { useApi } from '@/hooks/useApi';
import { useRole } from '@/navigation/role';
import { Button, makeStyles, Text } from '@/ui';

/** A rule of what the app never shows: behind a lock pill, not a paragraph. */
const Assurance = ({ children }: { children: string }) => (
  <Info label="Who can see this" icon="lock">
    {children}
  </Info>
);

/**
 * "/me/privacy": who can see you, and being searchable through official communities (TI-116)
 * (mock-ups HfPrivacy, HfPrivacyTeen). The searchable switch is the same setting as the one on
 * the community's page; the recruiting switch is the same as on Contacts and recruiting.
 */
export default function Privacy() {
  const styles = useStyles();
  const { role } = useRole();
  const { state } = useApi(() => api.settings());
  // Medical communities sit behind a switch that hides the kind everywhere (PRD §11); teens and
  // recruiters can't join them, so they're never told about them.
  const flags = useApi(() => api.flags());
  const medical =
    flags.state.status === 'ready' &&
    !!flags.state.data.medicalCommunities &&
    role !== 'teen' &&
    role !== 'recruiter';
  const [override, setOverride] = useState<MySettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardHolder = role === 'athlete' || role === 'alumni_athlete';

  const update = (body: Parameters<typeof api.updateSettings>[0]) =>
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
    <Screen title="Privacy" bar={<TopBar title="Me" />}>
      <PageTitle eyebrow="Me" title="Privacy" accent />
      <Async state={state}>
        {(loaded) => {
          const s = override ?? loaded;
          return (
            <>
              <Gutter gap="snug">
                {role === 'teen' && (
                  <Assurance>
                    Your profile is visible only to your team. You never appear in search or to
                    recruiters.
                  </Assurance>
                )}
                {role === 'parent' && (
                  <Assurance>
                    Your child’s profile is visible only to your team and family. It never appears
                    in search, recruiter views or card exports.
                  </Assurance>
                )}
                {medical && (
                  <Assurance>
                    Medical communities you join are private to you: never on your profile, never
                    searchable, never a recruiter filter.
                  </Assurance>
                )}
              </Gutter>

              {cardHolder && (
                <>
                  <View style={styles.block}>
                    <SectionTitle title="Searchable by recruiters" accent="recruiters" />
                    <Gutter>
                      <Info label="How this works">
                        Recruiters can filter by official communities, but only find members who
                        turn this on. Separate from joining; every search like this is logged. Needs
                        a published card.
                      </Info>
                    </Gutter>
                  </View>
                  <View>
                    {s.searchable.length === 0 ? (
                      <View style={styles.empty}>
                        <Text color="secondary">You’re not in any official community yet.</Text>
                      </View>
                    ) : (
                      s.searchable.map((x) => (
                        <SwitchRow
                          key={x.community.id}
                          bleed
                          label={x.community.name}
                          detail={x.on ? 'Recruiters can find you through it' : 'Not searchable'}
                          value={x.on}
                          onChange={(on) =>
                            update({ searchable: [{ communityId: x.community.id, on }] })
                          }
                        />
                      ))
                    )}
                    <View style={styles.after}>
                      <Button
                        label="Browse communities"
                        variant="secondary"
                        onPress={() => router.push('/me/communities')}
                      />
                    </View>
                  </View>

                  <View>
                    <SectionTitle title="Recruiting" accent />
                    <View style={styles.rows}>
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
                    <View style={styles.after}>
                      <Button
                        label="Contacts and recruiting"
                        variant="secondary"
                        onPress={() => router.push('/me/recruiting')}
                      />
                    </View>
                  </View>
                </>
              )}
              {error && (
                <Gutter>
                  <ErrorText>{error}</ErrorText>
                </Gutter>
              )}
            </>
          );
        }}
      </Async>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  block: { gap: spacing.snug },
  rows: { marginTop: spacing.snug },
  empty: { paddingHorizontal: spacing.md, paddingVertical: spacing.snug },
  after: { paddingHorizontal: spacing.md, paddingTop: spacing.snug },
}));
