// The web build gets no pushes (see push.ts): the same functions, doing nothing, so the web bundle
// never loads expo-notifications.

export const registerForPush = async (): Promise<string | null> => null;

export const unregisterPush = async (): Promise<void> => {};

export const usePushRegistration = (account: string | null): void => {
  void account;
};

export const usePushTaps = (signedIn: boolean): void => {
  void signedIn;
};
