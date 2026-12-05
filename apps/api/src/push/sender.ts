// =============================================================================================
// Push senders. `createExpoPushSender` talks to Expo's push service
// (https://exp.host/--/api/v2/push/send), which forwards to APNs and FCM; `createLogPushSender`
// only logs, for development and tests with no network config. The outbox worker
// (./outbox.ts) is the only caller, so nothing here runs inside a request or a transaction.
// =============================================================================================
import type { FastifyBaseLogger } from 'fastify';

/** One push to one phone. Text must already be safe for a lock screen (./outbox.ts decides). */
export interface PushMessage {
  /** The Expo push token (`ExponentPushToken[…]`). */
  to: string;
  title: string;
  body: string;
  /** Delivered to the app with the push: ids only, never names or text. */
  data: { notificationId: string; target: { kind: string; id: string } };
}

/**
 * Expo's answer for one message. `error` tickets carry Expo's code in `details.error`
 * (`DeviceNotRegistered`, `MessageRateExceeded`, …). `transient` marks a message whose request
 * failed as a whole (network, timeout, 5xx): it may be tried again later.
 */
export type PushTicket =
  | { status: 'ok'; id?: string }
  | { status: 'error'; message: string; details?: { error?: string }; transient?: boolean };

export interface PushSender {
  /** One ticket per message, in order. Should not throw; the worker copes if it does. */
  send: (messages: readonly PushMessage[]) => Promise<PushTicket[]>;
}

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most 100 messages per request. */
export const EXPO_BATCH = 100;

export interface ExpoSenderOptions {
  /** `EXPO_ACCESS_TOKEN`: needed only when the Expo project turns on enhanced push security. */
  accessToken?: string;
  /** How long one request may take before it is abandoned (and retried later). */
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/** Every message of a request that failed as a whole: tried again later. */
const failedAll = (count: number, message: string): PushTicket[] =>
  Array.from({ length: count }, () => ({ status: 'error' as const, message, transient: true }));

export const createExpoPushSender = ({
  accessToken,
  timeoutMs = 10_000,
  fetch: fetchImpl = fetch,
}: ExpoSenderOptions = {}): PushSender => {
  const sendBatch = async (batch: readonly PushMessage[]): Promise<PushTicket[]> => {
    let res: Response;
    try {
      res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(batch.map((m) => ({ ...m, sound: 'default' }))),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return failedAll(batch.length, timedOut ? 'Expo push timed out' : 'Expo push unreachable');
    }
    if (!res.ok) return failedAll(batch.length, `Expo push answered ${res.status}`);
    const body = (await res.json().catch(() => null)) as { data?: unknown } | null;
    const data = Array.isArray(body?.data) ? (body.data as PushTicket[]) : null;
    if (!data || data.length !== batch.length) {
      return failedAll(batch.length, 'Expo push answered without one ticket per message');
    }
    return data;
  };

  return {
    send: async (messages) => {
      const tickets: PushTicket[] = [];
      for (let i = 0; i < messages.length; i += EXPO_BATCH) {
        tickets.push(...(await sendBatch(messages.slice(i, i + EXPO_BATCH))));
      }
      return tickets;
    },
  };
};

/**
 * Development and tests with no network config: logs how many pushes would go out (never the
 * tokens or the text) and answers every one with an ok ticket.
 */
export const createLogPushSender = (log: Pick<FastifyBaseLogger, 'info'>): PushSender => ({
  send: async (messages) => {
    log.info(
      {
        count: messages.length,
        notifications: [...new Set(messages.map((m) => m.data.notificationId))],
      },
      'Push (log only, not sent)',
    );
    return messages.map(() => ({ status: 'ok' as const }));
  },
});
