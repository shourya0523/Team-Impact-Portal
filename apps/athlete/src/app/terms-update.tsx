import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CURRENT_TERMS_VERSION,
  LEGAL_DOCUMENT_IDS,
  LEGAL_DOCUMENT_NAMES,
  LEGAL_DOCUMENTS,
} from '@team-impact/contracts';
import { layout, spacing } from '@team-impact/ui-tokens';
import { api } from '@/api';
import { CheckRow, errorMessage } from '@/components/signup';
import { Panel, PanelLabel } from '@/components/start/controls';
import { BrandRow, Col, FlowTitle, useTone } from '@/components/start/kit';
import { ErrorText, Screen } from '@/components/ui';
import { useRole } from '@/navigation/role';
import { firstTab } from '@/navigation/tabs';
import { Button, Text, makeStyles } from '@/ui';

/**
 * "/terms-update": the Terms, Privacy Policy or Acceptable Use Policy changed since this account
 * last agreed, so the signed-in tabs send them here first (TI-107). Accepting records the new
 * version, like sign-up; a teen confirms again that a parent or guardian agreed. Signing out is
 * the only other way on.
 */
export default function TermsUpdate() {
  const styles = useStyles();
  const tone = useTone('navy');
  const insets = useSafeAreaInsets();
  const { role, ready, setMe, setRole } = useRole();
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [parentAgreed, setParentAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (!ready) return null;
  if (!role) return <Redirect href="/welcome" />;
  const isTeen = role === 'teen';

  const accept = async () => {
    setSending(true);
    setError(null);
    try {
      await api.acceptTerms({
        acceptTerms: true,
        termsVersion: CURRENT_TERMS_VERSION,
        ...(isTeen ? { parentAgreed: true as const } : {}),
      });
      router.replace(firstTab(role));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const signOut = () => {
    void api.signOut().catch(() => undefined);
    setMe(null);
    setRole(null);
    router.replace('/welcome');
  };

  return (
    <Screen
      flush
      title="Our terms have changed"
      ground="navy"
      footer={
        <>
          <Button
            label={sending ? 'Saving…' : 'Agree and continue'}
            disabled={!acceptTerms || sending || (isTeen && !parentAgreed)}
            onPress={accept}
          />
          <Button label="Sign out" variant="ghost" onPress={signOut} />
        </>
      }
    >
      <View style={[styles.brand, { paddingTop: insets.top + spacing.lg }]}>
        <BrandRow />
      </View>
      <View style={styles.page}>
        <FlowTitle
          eyebrow="Before you carry on"
          text="Our terms have changed"
          accent="changed"
          ground="navy"
        />
        <Col>
          <Text variant="lead">
            We’ve updated the Team IMPACT {LEGAL_DOCUMENT_NAMES}. Please read them and agree to keep
            using the app.
          </Text>
        </Col>
        <Panel style={styles.panel}>
          <PanelLabel color={tone.muted}>What changed</PanelLabel>
          <View accessibilityRole="list">
            {LEGAL_DOCUMENT_IDS.map((doc) => (
              <View key={doc} style={styles.doc}>
                <Text variant="lead" weight="semibold" accessibilityRole="text">
                  {LEGAL_DOCUMENTS[doc].title}
                </Text>
              </View>
            ))}
          </View>
          <Text variant="small" weight="medium" style={{ color: tone.muted }}>
            Version {CURRENT_TERMS_VERSION}
          </Text>
        </Panel>
        <Col gap="none">
          {isTeen && (
            <CheckRow
              label="A parent or guardian agreed to the new terms with me"
              checked={parentAgreed}
              onToggle={() => setParentAgreed((v) => !v)}
            />
          )}
          <CheckRow
            label={`I agree to the ${LEGAL_DOCUMENT_NAMES}`}
            checked={acceptTerms}
            onToggle={() => setAcceptTerms((v) => !v)}
          />
          {error && <ErrorText>{error}</ErrorText>}
        </Col>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  brand: { paddingHorizontal: spacing.md },
  page: { gap: spacing.sm + spacing['2xs'], paddingTop: spacing.xl + spacing.xs },
  panel: { marginTop: spacing.sm, gap: spacing.xs },
  doc: { minHeight: layout.minTouchTarget, justifyContent: 'center' },
}));
