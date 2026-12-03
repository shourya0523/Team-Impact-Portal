import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import { codeFromScan } from '@team-impact/contracts';
import { colors, radius, spacing } from '@team-impact/ui-tokens';
import { Button, LitEdge, Text, makeStyles } from '@/ui';

/** The viewfinder's corner marks: their size, stroke and inset from the edge. */
const CORNER = 44;
const STROKE = 4;
const INSET = 64;

/**
 * The QR viewfinder (mock-up `viewfinder`): the camera in a square, four corner marks and a lit
 * scan line, then what to do. Until the camera is allowed, the square stays dark with the way to
 * allow it (or to open Settings when the answer was no).
 */
export function QrScanner({
  paused,
  onScan,
}: {
  /** True while the screen shows a result; the camera stops reading codes. */
  paused: boolean;
  /** The code from the QR, or null when it isn't a Team IMPACT code. */
  onScan: (code: string | null) => void;
}) {
  const styles = useStyles();
  const [permission, requestPermission] = useCameraPermissions();
  const handled = useRef(false);

  useEffect(() => {
    if (!paused) handled.current = false;
  }, [paused]);

  const onBarcodeScanned = ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    handled.current = true;
    onScan(codeFromScan(data));
  };
  const granted = !!permission?.granted;
  const denied = !!permission && !granted && !permission.canAskAgain;
  const canOpenSettings = denied && Platform.OS !== 'web';

  return (
    <View style={styles.wrap}>
      <View style={styles.viewfinder}>
        {granted && (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={paused ? undefined : onBarcodeScanned}
          />
        )}
        <View style={styles.frame} pointerEvents="none">
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
          {granted && (
            <View style={styles.line}>
              <LitEdge height={3} />
            </View>
          )}
        </View>
        {!granted && (
          <View style={styles.ask}>
            {!permission ? (
              <ActivityIndicator color={colors.white} accessibilityLabel="Checking camera access" />
            ) : permission.canAskAgain ? (
              <Button label="Allow camera" size="sm" onPress={() => requestPermission()} />
            ) : canOpenSettings ? (
              <Button label="Open settings" size="sm" onPress={() => Linking.openSettings()} />
            ) : null}
          </View>
        )}
      </View>
      <View style={styles.copy}>
        <Text variant="lead" weight="semibold">
          Point at the code your coach shared
        </Text>
        <Text variant="label" weight="medium" color="muted">
          {denied
            ? 'Camera access is off for Team IMPACT. Turn it on in Settings, or type the code.'
            : 'To scan, Team IMPACT needs your camera. It’s only on while this screen is open.'}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => {
  const corner = { borderColor: colors.white, borderRadius: radius.box };
  return {
    wrap: { gap: spacing.md },
    viewfinder: {
      width: '100%',
      aspectRatio: 1,
      borderRadius: radius.box,
      overflow: 'hidden',
      backgroundColor: colors.card.face,
      borderWidth: 1,
      borderColor: t.stage.panelEdge,
    },
    frame: { position: 'absolute', top: INSET, left: INSET, right: INSET, bottom: INSET },
    corner: { position: 'absolute', width: CORNER, height: CORNER },
    tl: {
      ...corner,
      left: 0,
      top: 0,
      borderTopWidth: STROKE,
      borderLeftWidth: STROKE,
      borderBottomRightRadius: 0,
      borderTopRightRadius: 0,
      borderBottomLeftRadius: 0,
    },
    tr: {
      ...corner,
      right: 0,
      top: 0,
      borderTopWidth: STROKE,
      borderRightWidth: STROKE,
      borderBottomRightRadius: 0,
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
    },
    bl: {
      ...corner,
      left: 0,
      bottom: 0,
      borderBottomWidth: STROKE,
      borderLeftWidth: STROKE,
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    br: {
      ...corner,
      right: 0,
      bottom: 0,
      borderBottomWidth: STROKE,
      borderRightWidth: STROKE,
      borderTopLeftRadius: 0,
      borderTopRightRadius: 0,
      borderBottomLeftRadius: 0,
    },
    line: { position: 'absolute', left: spacing.sm, right: spacing.sm, top: '50%' },
    ask: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
    copy: { gap: spacing.xs },
  };
});
