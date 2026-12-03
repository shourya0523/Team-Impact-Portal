import { router } from 'expo-router';
import { Image, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '@team-impact/ui-tokens';
import { BrandRow, Col, FlowTitle } from '@/components/start/kit';
import { Button, LitEdge, Text, makeStyles } from '@/ui';

// Team Impact photo supplied by the project owner, who confirmed consent for its use here.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const HERO_PHOTO = require('../../assets/welcome-sideline.jpg') as number;
import { Screen } from '@/components/ui';

/** The hero band under the brand row (the mock-up's team photo). */
const HERO = 330;

/**
 * "/welcome": the landing page every user starts from (mock-up HfWelcome): the brand on the navy
 * ground, the hero band, "Your team. Your people." and the two ways in.
 */
export default function Welcome() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Screen
      flush
      title="Welcome"
      ground="navy"
      footer={
        <>
          <Button label="Create an account" onPress={() => router.push('/sign-up')} />
          <Button
            label="Scan a team QR code"
            variant="secondary"
            icon="qr"
            onPress={() => router.push('/scan')}
          />
        </>
      }
    >
      <View style={[styles.brand, { paddingTop: insets.top + spacing.lg }]}>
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
        <Col gap="sm" style={styles.dev}>
          <Button
            label="Mock sign-in"
            variant="secondary"
            size="sm"
            onPress={() => router.push('/dev-sign-in')}
          />
          <View style={styles.row}>
            <Button
              label="Card demo"
              variant="ghost"
              size="sm"
              stretch
              onPress={() => router.push('/dev/card-demo')}
            />
            <Button
              label="Tokens"
              variant="ghost"
              size="sm"
              stretch
              onPress={() => router.push('/dev/tokens')}
            />
          </View>
        </Col>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((t) => ({
  brand: { paddingHorizontal: spacing.md, paddingBottom: spacing.md + spacing['2xs'] },
  hero: {
    height: HERO,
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
