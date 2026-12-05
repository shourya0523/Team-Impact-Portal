// =============================================================================================
// Push notifications on iOS and Android (expo-notifications). The web build uses push.web.ts,
// which does nothing: browsers get no pushes, so the web bundle never loads this module.
//
// - `usePushRegistration(account)`: once someone is signed in and past onboarding and the terms
//   (the `(app)` layout), ask for permission (only while the OS still lets us ask) and register
//   this phone's Expo push token with the API (`POST /me/devices`). Never on a cold start
//   before sign-in.
// - `unregisterPush()`: on sign-out, tell the API to stop pushing to this phone
//   (`DELETE /me/devices`). Best effort: sign-out never waits on it failing.
// - `usePushTaps()`: a tapped push opens what it is about, like a row in the notifications list
//   (`hrefOf`), including the tap that launched the app.
// =============================================================================================
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
// Straight from the area file, not `@/api`: sign-out (api/session.ts) imports this module.
import { activity as api } from '@/api/activity';
import { hrefOf, pushDataOf } from './target';

// A push that arrives while the app is open still shows, so it isn't lost.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** The EAS project the push token belongs to (`extra.eas.projectId`, set in app.config.ts). */
const projectId = (): string | undefined =>
  Constants.easConfig?.projectId ??
  (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId;

/** The token this app registered for the signed-in account, kept for sign-out. */
let registered: string | null = null;

/** This phone's Expo push token, asking for permission first if `ask`. Null when there is none. */
const pushToken = async (ask: boolean): Promise<string | null> => {
  const id = projectId();
  if (!id) return null; // No EAS project configured (local builds): nothing to register.
  if (Platform.OS === 'android') {
    // Android 13+ shows the permission prompt only once a channel exists.
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Team Impact',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted) return null;
  return (await Notifications.getExpoPushTokenAsync({ projectId: id })).data;
};

/** Registers this phone for the signed-in account. Never throws. */
export const registerForPush = async (): Promise<string | null> => {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return null;
  try {
    const token = await pushToken(true);
    if (!token) return null;
    await api.registerDevice({ token, platform: Platform.OS });
    registered = token;
    return token;
  } catch {
    // No push in Expo Go on Android, a simulator without APNs, offline: the app works without it.
    return null;
  }
};

/** Stops pushes to this phone for the account signing out. Never throws, never asks. */
export const unregisterPush = async (): Promise<void> => {
  try {
    const token = registered ?? (await pushToken(false));
    registered = null;
    if (token) await api.unregisterDevice(token);
  } catch {
    // Already gone (404), offline: the API also drops tokens Expo reports as unregistered.
  }
};

/** Registers once per signed-in account (`account` is its id, or null while signed out). */
export const usePushRegistration = (account: string | null) => {
  useEffect(() => {
    if (account) void registerForPush();
  }, [account]);
};

/** Opens a tapped push's target and marks it read; ignores pushes that aren't ours. */
const openPush = (response: Notifications.NotificationResponse) => {
  const data = pushDataOf(response.notification.request.content.data);
  if (!data) return;
  router.push(hrefOf(data.target));
  void api.markNotificationsRead([data.notificationId]).catch(() => undefined);
};

/** Handles taps on pushes while signed in, including the one that launched the app. */
export const usePushTaps = (signedIn: boolean) => {
  useEffect(() => {
    if (!signedIn) return;
    const launched = Notifications.getLastNotificationResponse();
    if (launched) {
      openPush(launched);
      // So it doesn't open again the next time this layout mounts.
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(openPush);
    return () => subscription.remove();
  }, [signedIn]);
};
