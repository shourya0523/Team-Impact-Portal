import { useEffect } from 'react';
import { router } from 'expo-router';
import { Image, Platform, View, useWindowDimensions } from 'react-native';
import { spacing } from '@team-impact/ui-tokens';
import { BrandRow, Col, FlowTitle } from '@/components/start/kit';
import { useRole } from '@/navigation/role';
import { Button, LitEdge, Text, makeStyles } from '@/ui';

// Team Impact photo supplied by the project owner, who confirmed consent for its use here.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const HERO_PHOTO = require('../../assets/welcome-sideline.jpg') as number;
import { Screen } from '@/components/ui';

/**
 * The hero band under the brand row (the mock-up's team photo). It takes whatever height is left
 * between the brand row, the copy and the pinned buttons, so the page fits without scrolling: up to
 * the mock-up's height on tall phones, down to the minimum on short ones.
 */
const HERO = 330;

/**
 * The persona picker: the portal's "/demo" page, on the same host as this web build
 * (docs/deploy-demo.md). Everyone signed out of a persona goes back there to pick another.
 */
const DEMO_PICKER = '/demo';

const openDemoPicker = () =>
  (globalThis as { location?: { assign: (url: string) => void } }).location?.assign(DEMO_PICKER);

const HERO_MIN = 140;

/**
 * "/welcome": the landing page every user starts from (mock-up HfWelcome): the brand on the navy
 * ground, the hero band, "Your team. Your people." and the two ways in.
 */
export default function Welcome() {
  const styles = useStyles();
  // Exactly one screen tall, so the photo shrinks into the space left instead of the page
  // scrolling (inside a ScrollView, flex alone has no height to shrink against).
  const { height } = useWindowDimensions();
  // The mock API signs in by picking a role; the real one with email and password.
  const { devSignIn, demo } = useRole();
  // The web build is only hosted for the demo (staging): signed out means back to the picker.
  const toPicker = demo && Platform.OS === 'web';
  useEffect(() => {
    if (toPicker) openDemoPicker();
  }, [toPicker]);
  if (toPicker) return null;
  return (
    <Screen
      flush
      contentStyle={{ height }}
      title="Welcome"
      ground="navy"
      footer={
        <>
          <Button label="Create an account" onPress={() => router.push('/sign-up')} />
          <View style={styles.row}>
            <Button
              label="Sign in"
              variant="secondary"
              stretch
              // The real API: email and password. The mock API: the role picker.
              onPress={() => router.push(devSignIn ? '/dev-sign-in' : '/sign-in')}
            />
            <Button
              label="Scan QR code"
              variant="secondary"
              icon="qr"
              stretch
              onPress={() => router.push('/scan')}
            />
          </View>
        </>
      }
    >
      {/* A flush Screen already clears the status bar; this is only the brand's own space. */}
      <View style={styles.brand}>
        <BrandRow big />
      </View>
      <View style={styles.hero}>
        <Image
          source={HERO_PHOTO}
          resizeMode="cover"
          style={styles.photo}
          accessibilityLabel="A Team IMPACT athlete with their team on the sideline"
        />
        <View style={styles.edge}>
          <LitEdge height={3} />
        </View>
      </View>
      <View style={styles.copy}>
        <FlowTitle
          text={'Your team.\nYour people.'}
          accent="Your people."
          size="xxl"
          ground="navy"
        />
        <Col>
          <Text variant="lead">
            The Team IMPACT app keeps teams, families and coaches together, and gives every athlete
            an Impact Card.
          </Text>
        </Col>
      </View>
      {__DEV__ && (
        // Dev builds only, on one row so they don't push the page past the screen.
        <Col style={styles.dev}>
          <View style={styles.row}>
            <Button
              label="Card demo"
              variant="ghost"
              size="sm"
              onPress={() => router.push('/dev/card-demo')}
            />
            <Button
              label="Tokens"
              variant="ghost"
              size="sm"
              onPress={() => router.push('/dev/tokens')}
            />
          </View>
        </Col>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  brand: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md + spacing['2xs'],
  },
  hero: {
    flex: 1,
    minHeight: HERO_MIN,
    maxHeight: HERO,
    overflow: 'hidden',
    backgroundColor: t.stage.panel,
    borderTopWidth: 1,
    borderTopColor: t.stage.panelEdge,
  },
  photo: { width: '100%', height: '100%' },
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  copy: { gap: spacing.sm, paddingTop: spacing.lg },
  dev: { marginTop: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.sm },
}));
